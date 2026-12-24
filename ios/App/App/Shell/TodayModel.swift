import Foundation
import Observation
import SwiftUI

/// Native Today's data and what you can do on it: the view (GET /api/today and /api/plan, kept
/// so the next start draws at once), and beyond it the morning check, the watch's vitals, race
/// week and the notes about shoes and your PC (Android's TodayModel in TodayMore.kt).
@MainActor
@Observable
final class TodayModel {
    @ObservationIgnored weak var shell: ShellModel?
    private let engine: EngineBridge
    private let keys = UserDefaults.standard

    var data: Today?
    /** Reading for the first time, with nothing kept to show meanwhile. */
    var loading = false
    /** The last read didn't come back, and there's nothing to show. */
    var failed = false
    var check: Check?
    var vitals: Vitals?
    /** The run just in, for how it finished (its sheet's model, with only that read). */
    var justIn: WorkoutModel?
    var raceWeek: RaceWeek?
    /** Anxiety before and after a run, when that's on (Anxiety.swift). */
    var anxious: Anxious?
    var shoes: ShoesNote?
    var pairHint = false
    var busy = false
    /** Changing a finished morning check: open again until Done (or a moment after the last answer). */
    var checkEditing = false
    /** Counts answers, so the check can fold a moment after the last one. */
    var checkTouched = 0
    /** "More today" open (kept while the app runs). */
    var moreOpen = false
    /** Milestones put away here (ids and their workouts'), told to the engine too. */
    var away: Set<String> = []
    /** Today's cards have settled in once this run of the app: after that they're simply there. */
    var settled = false
    /** Changes to the plan that landed (a day swapped or taken back): a tap you feel, each. */
    var planChanges = 0

    /** Something wrote since the last read (a sync, a mark…). */
    @ObservationIgnored var stale = true
    @ObservationIgnored private var readOn: String?
    @ObservationIgnored private var fetching = false
    @ObservationIgnored private var raceFor: String?
    @ObservationIgnored private var shoesShown = false
    @ObservationIgnored private var synced: CheckedContinuation<Void, Never>?

    init(engine: EngineBridge) {
        self.engine = engine
        // Last time's Today, drawn at once while it's read again.
        if let t = keys.string(forKey: "tartan.today.json") {
            data = parseToday(t, keys.string(forKey: "tartan.today.plan"))
        }
    }

    /** Read again only when something changed since, or the day did. */
    func freshen() {
        if stale || data == nil || readOn != isoDay(Date()) {
            Task { await fetch() }
        }
    }

    func fetch() async {
        guard !fetching else { return }
        fetching = true
        defer { fetching = false }
        stale = false
        if data == nil { loading = true }
        async let t = engine.get("/api/today")
        async let p = engine.get("/api/plan")
        let todayJson = await t
        let planJson = await p
        loading = false
        guard let todayJson, let view = parseToday(todayJson, planJson) else {
            stale = true
            failed = data == nil
            return
        }
        failed = false
        data = view
        readOn = isoDay(Date())
        // Screenshots: Today with its data (before the first plan, with TartanNoPlan, once it's gone).
        if view.last != nil && (!Launch.noPlan || !view.planOn) { Launch.ready("today") }
        keys.set(todayJson, forKey: "tartan.today.json")
        keys.set(planJson, forKey: "tartan.today.plan")
        await loadMore(view)
    }

    /** What Today reads beyond its view, each when it comes. */
    private func loadMore(_ view: Today) async {
        async let r = engine.get("/api/readiness")
        async let sh = engine.get("/api/shoes")
        async let ax = engine.get("/api/anxiety")
        async let pr = engine.rpc("prefs")
        let readiness = await r
        if let json = readiness, let c = parseCheck(json) {
            check = c
            // Screenshots: the session's suggestion (TartanRain), or the choices to open (TartanOpen choices).
            if Launch.rain && c.swap != nil { Launch.ready("rain") }
            if Launch.open == "choices" && c.choices != nil { Launch.ready("choices") }
        }
        if let json = readiness { vitals = parseVitals(json) }
        // Just back from a run: how it went against the plan and last time, as its sheet has it.
        if let l = view.last, l.justIn {
            let m = WorkoutModel(engine: engine, id: l.id)
            await m.loadFinish()
            justIn = m
        } else {
            justIn = nil
        }
        if let json = await ax, let a = parseAnxious(json) { anxious = a }
        if let race = view.race, let d = race.daysToGo, (0...7).contains(d) {
            let key = jsonText(race.json)
            if raceFor != key || raceWeek == nil, case .success(let json) = await engine.rpc("raceWeek", ["race": race.json]) {
                raceWeek = parseRaceWeek(json)
                raceFor = key
            }
        } else {
            raceWeek = nil
        }
        if let json = await sh { shoes = shoesNote(J(json: json)) }
        if case .success(let json) = await pr {
            let o = J(json: json)
            shell?.tookInUse(o["inUse"])
            // Pairing with a PC is a tool beyond the coach: suggested to someone who uses others.
            pairHint = keys.string(forKey: "tartan.today.pairHint") == nil && !o["paired"].bool && (shell?.inUse.power ?? false)
        }
    }

    /** Pull to refresh is Sync now: the sync writes, the page says changed, Today reads again. */
    func refresh() async {
        syncDone()
        shell?.goAction("sync")
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            synced = c
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(20))
                self?.syncDone()
            }
        }
        stale = true
        await fetch()
    }

    /** A word after something done here ("Marked done."), as the page's messages show. */
    func say(_ text: String) {
        shell?.say(text)
    }

    func syncDone() {
        synced?.resume()
        synced = nil
    }

    // MARK: - Notes

    private func shoesNote(_ v: J) -> ShoesNote? {
        let list = v["shoes"].array
        let strava = list.filter { $0["strava_id"].str != nil && !$0["retired"].bool }
        if !strava.isEmpty && (shoesShown || keys.string(forKey: "tartan.today.shoesFound") == nil) {
            keys.set("1", forKey: "tartan.today.shoesFound")
            shoesShown = true
            let n = strava.count
            let names = strava.map { "\($0["name"].text) (\(Int(($0["km"].num ?? 0).rounded())) km)" }.joined(separator: ", ")
            return ShoesNote(title: n == 1 ? "Found your pair from Strava" : "Found your \(n) pairs from Strava",
                             text: "\(names). Runs count to them from now on, and Today says when one is close to done.",
                             go: "See them", quiet: "OK", key: "shoesFound")
        }
        let runs = v["runs"]
        if list.isEmpty, keys.string(forKey: "tartan.today.shoesNudgeOff") == nil, (runs["count"].int ?? 0) >= 3,
           let first = runs["first"].str.flatMap(isoInstant), Date().timeIntervalSince(first) > 7 * 86400 {
            return ShoesNote(title: "Which shoes do you run in?", text: "Add a pair and Tartan counts their kilometres from your runs, and says when they're close to done.",
                             go: "Add a pair", quiet: "Not now", key: "shoesNudgeOff")
        }
        return nil
    }

    func dismissShoes() {
        if let s = shoes { keys.set("1", forKey: "tartan.today.\(s.key)") }
        shoesShown = false
        shoes = nil
    }

    func dismissPair() {
        keys.set("1", forKey: "tartan.today.pairHint")
        pairHint = false
    }

    func scanPair() {
        Task {
            if case .success(let r) = await engine.rpc("scanPair"), r == "true" { dismissPair() }
        }
    }

    /** A milestone put away from Today, and what the same workout earned with it. */
    func putAway(_ m: Moment) {
        away.insert(m.id)
        if let a = m.activity { away.insert(a) }
        Task { _ = await engine.send("/api/milestones/seen", method: "POST", body: ["id": m.id]) }
    }

    /** The milestone Today shows now: the most notable not put away. */
    func moment(_ t: Today) -> Moment? {
        t.milestones.first { m in
            if away.contains(m.id) { return false }
            if let a = m.activity, away.contains(a) { return false }
            return true
        }
    }

    // MARK: - The morning check

    /** An answer: sleep, legs, or where and how much it hurts (clearPain: nothing). */
    func answer(sleep: Int? = nil, legs: Int? = nil, pain: (area: String, level: Int)? = nil, clearPain: Bool = false) {
        guard let c = check else { return }
        var b: [String: Any] = [:]
        // Only what's been answered: a question left open stays open (it isn't taken as "OK").
        if !c.measured, let s = sleep ?? c.sleep { b["sleep"] = s }
        if let l = legs ?? c.legs { b["legs"] = l }
        checkTouched += 1
        let p = clearPain ? nil : (pain ?? c.pain)
        if let p { b["pain"] = ["area": p.area, "level": p.level] as [String: Any] } else { b["pain"] = NSNull() }
        send("/api/readiness", method: "PUT", body: b)
    }

    /** The nudge asked for on Today's session (nil until it comes), and whether it's coming. */
    var nudge: String?
    var nudging = false

    /**
     * Change today's session: a choice from the card (what it suggested, with its reason) or from
     * Different plan today? (a swim, a ride, the treadmill, a shorter run, another day), or Run
     * anyway. Every change undoes with one tap (undoChange).
     */
    func change(_ c: DayChoice, fromCard: Bool) {
        guard let ch = check else { return }
        let target: (String, String)? = fromCard ? ch.swap.map { ($0.date, $0.kind) } : ch.choices.map { ($0.date, $0.kind) }
        guard let t = target else { return }
        let (date, kind) = t
        var b: [String: Any] = ["date": date, "kind": kind]
        if c.to == "run" {
            b["to"] = "keep"; b["reason"] = "ran anyway"
        } else {
            b["to"] = c.to
            if let d = c.day { b["day"] = d }
            let why = ch.swap?.why.map { $0.prefix(1).lowercased() + $0.dropFirst() } ?? "the weather"
            b["reason"] = fromCard ? why : "not feeling it"
        }
        send("/api/plan/swap", method: "POST", body: b)
    }

    /** Take today's change back. */
    func undoChange() {
        guard let s = check?.swap, s.taken else { return }
        send("/api/plan/swap", method: "POST", body: ["date": s.date, "kind": s.kind, "undo": true])
    }

    /** A few words from your own data (the coach's, with a cloud key; Tartan's otherwise). */
    func askNudge() {
        guard !nudging else { return }
        nudging = true
        Task {
            switch await engine.send("/api/today/nudge", method: "POST", body: [:]) {
            case .success(let text):
                let words = J(json: text)["text"].str
                withAnimation(Motion.settle) { nudge = words }
            case .failure(let e): say("Couldn't get it: \(e.message)")
            }
            nudging = false
        }
    }

    /** How anxious before a run, or after `run`: 1 calm to 5 very anxious; nil, not now. */
    func sayAnxious(before: Bool, run: String?, level: Int?) {
        var b: [String: Any] = ["when": before ? "before" : "after"]
        if let run { b["run"] = run }
        if let level { b["level"] = level }
        busy = true
        Task {
            switch await engine.send("/api/anxiety", method: "PUT", body: b) {
            case .success(let text):
                if let a = parseAnxious(text) { withAnimation(Motion.settle) { anxious = a } }
            case .failure(let e): say("Couldn't save: \(e.message)")
            }
            busy = false
        }
    }

    /** Swap today's hard session for an easy run, or undo it. */
    func swap(undo: Bool) {
        guard let c = check else { return }
        var b: [String: Any] = ["date": c.date]
        if undo {
            if let k = c.swapKind { b["kind"] = k }
            b["undo"] = true
        } else {
            if let k = c.sessionKind { b["kind"] = k }
            b["reason"] = c.reasons.isEmpty ? "a hard day" : c.reasons.joined(separator: ", ")
        }
        send("/api/plan/swap", method: "POST", body: b)
    }

    private func send(_ path: String, method: String, body: [String: Any]) {
        busy = true
        Task {
            switch await engine.send(path, method: method, body: body) {
            case .success(let text):
                if let c = parseCheck(text) {
                    // The session card morphs into its new state (and back, on Undo) instead of jumping.
                    withAnimation(Motion.settle) { check = c }
                    if path == "/api/plan/swap" { planChanges += 1 }
                }
            case .failure(let e): say("Couldn't save: \(e.message)")
            }
            busy = false
        }
    }

    /** Tick today's session off by hand (the watch stayed home). */
    func mark(date: String, kind: String) {
        busy = true
        Task {
            switch await engine.send("/api/plan/mark", method: "PUT", body: ["date": date, "kind": kind, "done": true]) {
            case .success:
                say("Marked done.")
                stale = true
                await fetch()
            case .failure(let e): say("Couldn't mark it: \(e.message)")
            }
            busy = false
        }
    }

    // MARK: - Race week

    func pacingToWatch(_ r: RaceGoal, _ w: RaceWeek) {
        guard let p = w.pacing else { return }
        busy = true
        Task {
            let ok = await engine.rpc("pacingToWatch", ["name": "\(r.name) \(clock(p.timeS))", "distance_km": r.km, "time_s": p.timeS])
            if case .success(let v) = ok, v == "true" { say("The pacing workout is on your watch: start it from the sport mode's workout options.") }
            else { say("Couldn't put it on the watch. Is it nearby, with Bluetooth on?") }
            busy = false
        }
    }

    func ticked(_ r: RaceGoal) -> Set<String> {
        Set(keys.stringArray(forKey: "tartan.today.raceweek.\(r.date ?? "")") ?? [])
    }

    func tick(_ r: RaceGoal, _ item: String, _ on: Bool) {
        var now = ticked(r)
        if on { now.insert(item) } else { now.remove(item) }
        keys.set(Array(now), forKey: "tartan.today.raceweek.\(r.date ?? "")")
    }
}
