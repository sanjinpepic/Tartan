import SwiftUI

/// Anxiety before and after runs (src/anxiety.ts): the coach's question on Today, and what running
/// did to it week by week on Progress. Off until it's turned on in Settings; then neither shows.
/// Android's Anxiety.kt is the reference.

struct Anxious {
    /** What the coach asks now: before the run or after it (then which run), in the engine's words. */
    struct Ask { let before: Bool; let run: String?; let question: String; let detail: String }
    /** The answer that stands, 1 calm to 5 very anxious, in a line. */
    struct Said { let before: Bool; let run: String?; let level: Int; let text: String }
    /** One week (its Monday): the averages before and after runs, nil without answers, and its km. */
    struct Week { let week: String; let current: Bool; let km: Double; let before: Double?; let after: Double?; let arriving: Double? }

    let on: Bool
    let ask: Ask?
    let said: Said?
    /** Oldest first. */
    let weeks: [Week]
    let lines: [String]
    let amount: String?
    let care: String?

    /** There's a question, or an answer to change. */
    var shows: Bool { on && (ask != nil || said != nil) }
    /** It's about the run just done, not the one to come. */
    var isAfter: Bool { !(ask?.before ?? said?.before ?? true) }
}

func parseAnxious(_ json: String) -> Anxious? {
    let v = J(json: json)
    guard v.object != nil else { return nil }
    let a = v["ask"], s = v["said"]
    return Anxious(
        on: v["on"].bool,
        ask: a.object == nil ? nil : Anxious.Ask(before: a["when"].text == "before", run: a["run"].str, question: a["question"].text, detail: a["detail"].text),
        said: s.object == nil ? nil : Anxious.Said(before: s["when"].text == "before", run: s["run"].str, level: s["level"].int ?? 0, text: s["text"].text),
        weeks: v["weeks"].array.map { w in
            Anxious.Week(week: w["week"].text, current: w["current"].bool, km: w["km"].num ?? 0, before: w["before"].num, after: w["after"].num, arriving: w["arriving"].num)
        },
        lines: v["lines"].strings, amount: v["amount"]["text"].str, care: v["care"].str)
}

private let anxietyNames = ["Calm", "A little anxious", "Anxious", "Quite anxious", "Very anxious"]

/// The coach's question: five taps from calm to very anxious, or Not now. Answered, the line it
/// left, with Change.
struct AnxietyAskCard: View {
    let v: Anxious
    let today: TodayModel
    @State private var changing = false

    var body: some View {
        Card {
            if let a = v.ask {
                question(a.question, a.detail, before: a.before, run: a.run, chosen: nil)
            } else if let s = v.said {
                if changing {
                    question(s.before ? "How anxious do you feel before your run?" : "How anxious did you feel after your run?", "", before: s.before, run: s.run, chosen: s.level)
                } else {
                    HStack(alignment: .firstTextBaseline) {
                        Text(s.text).font(.subheadline)
                        Spacer(minLength: 8)
                        Button("Change") { withAnimation(Motion.settle) { changing = true } }.font(.subheadline)
                    }
                }
            }
        }
        .sensoryFeedback(.selection, trigger: v.said?.level)
    }

    @ViewBuilder private func question(_ title: String, _ detail: String, before: Bool, run: String?, chosen: Int?) -> some View {
        // The coach's mark says who asks: no line above the heading (DESIGN.md, Headings).
        HStack(spacing: 14) {
            Image(systemName: "ellipsis.bubble")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Brand.onContainer)
                .frame(width: 40, height: 40)
                .background(Brand.container, in: Circle())
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.title3.weight(.bold)).accessibilityAddTraits(.isHeader)
                if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
            }
        }
        HStack(spacing: 6) {
            ForEach(1...5, id: \.self) { n in
                level(n, on: chosen == n) {
                    changing = false
                    today.sayAnxious(before: before, run: run, level: n)
                }
            }
        }
        .disabled(today.busy)
        HStack {
            Text(anxietyNames[0])
            Spacer()
            Text(anxietyNames[4])
        }
        .font(.footnote).foregroundStyle(.secondary)
        .accessibilityHidden(true)
        Button(chosen == nil ? "Not now" : "Keep it") {
            if chosen == nil { today.sayAnxious(before: before, run: run, level: nil) } else { withAnimation(Motion.settle) { changing = false } }
        }
        .font(.subheadline)
        .disabled(today.busy)
    }

    @ViewBuilder private func level(_ n: Int, on: Bool, action: @escaping () -> Void) -> some View {
        let label = Text("\(n)").font(.headline.monospacedDigit()).frame(maxWidth: .infinity)
        Group {
            if on {
                Button(action: action) { label }.buttonStyle(.glassProminent)
            } else {
                Button(action: action) { label }.buttonStyle(.glass)
            }
        }
        .buttonBorderShape(.capsule)
        .accessibilityLabel("\(n), \(anxietyNames[n - 1])")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private func oneDecimal(_ x: Double) -> String { String(format: "%.1f", x) }

/// A row per week, newest first: before and after runs on one line from calm to very anxious, and
/// the km. Then whether the weeks you ran more were calmer.
struct AnxietyWeeks: View {
    let v: Anxious
    /** Terrain gray (the web's --s-context) for before, tartan for after: blue and orange mean something else. */
    private let before = Brand.adaptive(0x9A8B88, 0x8F8280)
    private let after = Brand.tint

    var body: some View {
        ForEach(Array(v.lines.enumerated()), id: \.offset) { _, l in Text(l) }
        if v.lines.isEmpty {
            Text(v.weeks.isEmpty ? "Nothing yet. Answer your coach on Today before a run and after it, and the week shows here." : "Answer before and after the same run to see what it does.")
                .font(.subheadline).foregroundStyle(.secondary)
        }
        if !v.weeks.isEmpty {
            VStack(spacing: 0) {
                HStack {
                    Text(anxietyNames[0])
                    Spacer()
                    Text(anxietyNames[4])
                }
                .font(.caption).foregroundStyle(.secondary)
                .padding(.leading, 84).padding(.trailing, 64)
                .accessibilityHidden(true)
                ForEach(Array(v.weeks.suffix(12).reversed().enumerated()), id: \.offset) { _, w in row(w) }
            }
            HStack(spacing: 14) {
                key(before, "Before runs")
                key(after, "After runs")
            }
            if let a = v.amount { Text(a).font(.subheadline) }
            if let c = v.care {
                Text(c).font(.subheadline).foregroundStyle(Brand.onTonal)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .background(Brand.tonal, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
        }
    }

    private func key(_ c: Color, _ text: String) -> some View {
        HStack(spacing: 6) {
            Circle().fill(c).frame(width: 10, height: 10)
            Text(text).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func row(_ w: Anxious.Week) -> some View {
        let b = w.before ?? w.arriving
        let label = w.current ? "This week" : dateShort(w.week)
        let far = "\(String(format: "%.0f", w.km)) km"
        return HStack(spacing: 0) {
            Text(label).font(.subheadline).lineLimit(1).frame(width: 84, alignment: .leading)
            track(b, w.after).frame(height: 12)
            Text(far).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1).frame(width: 64, alignment: .trailing)
        }
        .frame(height: 34)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(label), \(spoken(b, w.after)), \(far)")
    }

    private func spoken(_ b: Double?, _ a: Double?) -> String {
        guard let b else { return "no answers" }
        guard let a else { return "\(oneDecimal(b)) before" }
        return "\(oneDecimal(b)) before, \(oneDecimal(a)) after"
    }

    private func track(_ b: Double?, _ a: Double?) -> some View {
        GeometryReader { g in
            let room = g.size.width - 12
            let at = { (level: Double) -> CGFloat in room * CGFloat((level - 1) / 4) }
            ZStack(alignment: .leading) {
                Capsule().fill(Brand.well).frame(height: 2)
                if let b, let a {
                    Capsule().fill(after.opacity(0.34)).frame(width: abs(at(a) - at(b)), height: 4).offset(x: min(at(a), at(b)) + 6)
                }
                if let b { Circle().fill(before).frame(width: 12, height: 12).offset(x: at(b)) }
                if let a { Circle().fill(after).frame(width: 12, height: 12).offset(x: at(a)) }
            }
            .frame(height: 12)
        }
    }
}
