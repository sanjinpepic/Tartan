import SwiftUI
import Charts

/// Progress, native on iPhone (Android's ProgressScreen.kt): how your training is adding up.
/// A range (the Week, 12 weeks, 6 months, a year): the totals, what's changing, your race and
/// its shape, weekly distance, fitness, consistency, the intensity mix, easy-run efficiency, long
/// runs and personal bests; the Week day by day, step back and forth.
struct ProgressScreen: View {
    let shell: ShellModel
    let m: ProgressModel
    @State private var seasonOpen = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("How your training is adding up").font(.subheadline.weight(.medium)).foregroundStyle(.secondary).padding(.horizontal, 4)
                    Picker("Range", selection: Binding(get: { m.range }, set: { v in withAnimation(.smooth) { m.range = v } })) {
                        ForEach(RANGES, id: \.self) { r in Text(RANGE_LABEL[r] ?? "").tag(r) }
                    }
                    .pickerStyle(.segmented)
                    if m.range == 7 {
                        if let w = m.weeks[m.weekOf ?? ""] { ProgressWeek(w: w, m: m, shell: shell) } else { waiting }
                    } else if let d = m.dash[m.range] {
                        RangeView(d: d, shape: m.shape[m.range], dur: m.durability[m.range], grid: m.grid[m.range], anxious: m.anxious[m.range], shell: shell)
                    } else {
                        waiting
                    }
                    // This year or this plan, briefly, to look back on and share.
                    SeasonRow { seasonOpen = true }
                    Button { shell.go("you") } label: {
                        HStack(spacing: 14) {
                            Image(systemName: "figure.stand").font(.title3).foregroundStyle(Brand.onContainer).frame(width: 44, height: 44)
                                .background(Brand.container, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Your body").font(.headline)
                                Text("Which muscles your training loads, and when they're fresh").font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                        .padding(18)
                        .background(Brand.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                    }
                    .buttonStyle(Press())
                    .foregroundStyle(Color.primary)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .background(Brand.ground)
            .refreshable { m.forget(); m.ensure() }
            .onScrollGeometryChange(for: CGFloat.self) { g in g.contentOffset.y + g.contentInsets.top } action: { old, new in shell.scrolled(by: new - old, at: new) }
            .safeAreaInset(edge: .bottom, spacing: 0) { BarSpace(on: shell.navOn) }
            .navigationTitle("Progress")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { SyncChip(lanes: shell.board) { shell.openBoard() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { shell.go("settings") } label: { Image(systemName: "gearshape") }.accessibilityLabel("Settings")
                }
            }
            .sheet(isPresented: $seasonOpen) { SeasonSheet(shell: shell) }
            .task {
                // Screenshots (Launch): Your season open (or its picture), once Progress has its data.
                guard Launch.open == "season" || Launch.open == "seasonshare" else { return }
                for _ in 0..<120 where m.dash[m.range] == nil { try? await Task.sleep(for: .milliseconds(500)) }
                try? await Task.sleep(for: .seconds(1))
                seasonOpen = true
            }
            .onChange(of: m.range) { m.ensure() }
            .onChange(of: m.weekOf) { m.ensure() }
            .onAppear { m.ensure() }
        }
    }

    /** Still reading it, or it couldn't be read. */
    @ViewBuilder private var waiting: some View {
        if m.failed.contains(m.shown) {
            CouldntLoad { m.ensure() }
        } else {
            ProgressView().controlSize(.large).frame(maxWidth: .infinity, minHeight: 240)
        }
    }
}

/// What a page says when it couldn't be read, with a way to try again (Activities, Progress).
struct CouldntLoad: View {
    let again: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't load this", systemImage: "exclamationmark.triangle")
        } actions: {
            Button("Try again") { again() }.buttonStyle(.glass)
        }
        .padding(.vertical, 24)
    }
}

/// A card with a title, a line under it, and what it says.
private struct PCard<Content: View>: View {
    let title: String
    var sub: String?
    var how: String?
    @ViewBuilder var content: Content
    @State private var showHow = false

    var body: some View {
        Card {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.title3.weight(.bold)).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                if how != nil {
                    Button { withAnimation(.smooth) { showHow.toggle() } } label: { Image(systemName: "info.circle") }
                        .accessibilityLabel(showHow ? "Hide how it's worked out" : "How it's worked out")
                }
            }
            if let sub, !sub.isEmpty { Text(sub).font(.subheadline).foregroundStyle(.secondary) }
            if showHow, let how { Text(how).font(.footnote).foregroundStyle(.secondary).transition(.opacity) }
            content
        }
    }
}

private func n1(_ x: Double) -> String { String(format: "%.1f", x) }
private func n0(_ x: Double) -> String { String(format: "%.0f", x) }
private func nWorkouts(_ n: Int) -> String { n == 1 ? "1 workout" : "\(n) workouts" }

private struct Kpis: View {
    let items: [(String, String)]
    var body: some View {
        HStack(spacing: 8) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, kv in
                VStack(alignment: .leading, spacing: 2) {
                    Text(kv.0).font(.caption.weight(.medium)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.75)
                    Text(kv.1).font(.figure(.title3)).lineLimit(1).minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12).padding(.vertical, 10)
                .background(Brand.well, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .accessibilityElement(children: .combine)
            }
        }
    }
}

private struct RangeView: View {
    let d: Dash
    let shape: [ShapeLine]?
    let dur: Durab?
    let grid: [GridWeek]?
    let anxious: Anxious?
    let shell: ShellModel

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Array(d.totals.enumerated()), id: \.offset) { i, t in
                VStack(alignment: .leading, spacing: 2) {
                    Text(t.label).font(.caption.weight(.medium)).foregroundStyle(i == 0 ? Brand.onContainer : Color.secondary).lineLimit(1)
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text(t.km < 100 ? n1(t.km) : n0(t.km)).font(.figure(.title2)).lineLimit(1).minimumScaleFactor(0.6)
                            .contentTransition(.numericText(value: t.km))
                        Text("km").font(.caption.weight(.medium)).foregroundStyle(.secondary)
                    }
                    // The workouts and the hours a line each (as on Android), never a dot left at a line's end.
                    Text(nWorkouts(t.workouts)).font(.caption2).foregroundStyle(.secondary).lineLimit(1).contentTransition(.numericText(value: Double(t.workouts)))
                    Text("\(n1(t.hours)) h").font(.caption2).foregroundStyle(.secondary).lineLimit(1).contentTransition(.numericText(value: t.hours))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(i == 0 ? Brand.container : Brand.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .accessibilityElement(children: .combine)
            }
        }
        if !d.changing.isEmpty {
            PCard(title: "What's changing") {
                ForEach(Array(d.changing.prefix(4).enumerated()), id: \.offset) { _, tk in
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: tk.tone == "good" ? "checkmark" : tk.tone == "watch" ? "exclamationmark.triangle" : "arrow.up")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(tk.tone == "good" ? Brand.good : tk.tone == "watch" ? Brand.watch : Brand.onContainer)
                            .frame(width: 28, height: 28)
                            .background(tk.tone == "good" ? Brand.goodContainer : tk.tone == "watch" ? Brand.watchContainer : Brand.container, in: Circle())
                            .accessibilityLabel(toneWord(tk.tone))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(tk.title).font(.subheadline.weight(.semibold))
                            Text(tk.detail).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
        if let r = d.race { RaceInfoCard(r: r) }
        if let s = shape, !s.isEmpty { RaceShape(lines: s, raceKm: d.race?.km) }
        if !d.weeks.isEmpty { weekly }
        // What running does to anxiety, week by week, when the coach asks about it.
        if let a = anxious, a.on {
            PCard(title: "Anxiety and running", how: "The average of your own answers, over runs where you gave both. It isn't a test or a diagnosis.") { AnxietyWeeks(v: a) }
        }
        fitness
        consistency
        intensity
        PCard(title: "Easy-run efficiency", how: "How far you go per heartbeat on easy runs. Up means the same effort carries you further.") {
            if d.efficiency.count >= 2 {
                Text("\(String(format: "%.2f", d.efficiency.last!.value)) m a beat lately").font(.headline)
                LineChartView(points: d.efficiency, colour: Brand.fitness, say: { String(format: "%.2f", $0) })
            } else {
                Text("Needs a few weeks of easy runs with heart rate.").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        if let u = dur, !u.runs.isEmpty {
            PCard(title: "Long runs: does the effort hold?", how: "Heart rate against hill-adjusted pace, the second half against the first. Under 5% is a well-built aerobic base; heat and tired legs push it up.") {
                Text(u.summary).font(.body)
                drift(u)
                ForEach(Array(u.runs.prefix(5).enumerated()), id: \.offset) { _, run in
                    HStack {
                        Text(dateShort(run.date)).font(.subheadline).foregroundStyle(.secondary).lineLimit(1).fixedSize().frame(minWidth: 64, alignment: .leading)
                        Text(run.text).font(.subheadline)
                        Spacer()
                        Text("\(n1(run.drift))%").font(.subheadline.weight(.semibold).monospacedDigit())
                    }
                }
            }
        }
        PCard(title: "Personal bests", how: "From Strava best efforts on synced runs") {
            if d.bests.isEmpty {
                Text("Synced Strava runs with detail add their best efforts here.").font(.subheadline).foregroundStyle(.secondary)
            }
            VStack(spacing: 0) {
                ForEach(Array(d.bests.enumerated()), id: \.offset) { i, b in
                    if i > 0 { Divider() }
                    Button { shell.openActivity(b.activity) } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(b.name).font(.subheadline.weight(.semibold))
                                Text(dateShort(b.date)).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 1) {
                                Text(clock(b.seconds)).font(.figure(.title3))
                                if let p = b.pace { Text("\(p) /km").font(.caption).foregroundStyle(.secondary) }
                            }
                        }
                        .padding(.vertical, 8)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(Press())
                    .foregroundStyle(Color.primary)
                }
            }
        }
    }

    /** The steady long runs' drift, from two of them; sliding says whether each held. */
    @ViewBuilder private func drift(_ u: Durab) -> some View {
        let steady = Array(u.runs.filter { $0.steady }.reversed())
        if steady.count >= 2 {
            Text("Drift per long run").font(.headline)
            LineChartView(points: steady.map { Point(date: $0.date, value: $0.drift) }, colour: Brand.fitness, say: { "\(n1($0))%" }, more: { steady[$0].held })
        }
    }

    private var weekly: some View {
        let done = d.weeks.dropLast()
        let avg = done.isEmpty ? 0 : done.reduce(0) { $0 + $1.km } / Double(done.count)
        let sub = "Average \(n1(avg)) km a week" + (d.weekHit.map { "; target met in \($0.hit) of the last \($0.of) weeks" } ?? "; this week highlighted")
        return PCard(title: "Weekly distance", sub: sub) {
            ColumnsView(name: "Weekly distance", unit: "km", headline: "This week \(n1(d.weeks.last?.km ?? 0)) km", columns: columns, lit: d.weeks.count - 1, target: d.targetKm, height: 180)
        }
    }

    private var columns: [Column] {
        d.weeks.enumerated().map { i, w in
            let day = dateShort(w.week)
            return Column(id: i, label: day, value: w.km, said: "Week of \(day) · \(n1(w.km)) km · \(nWorkouts(w.workouts))")
        }
    }

    private var fitness: some View {
        let s = d.fitness
        var sub = ""
        if s.count >= 2 {
            let ch = s.last!.value - s.first!.value
            sub = abs(ch) < 1 ? "Holding at \(n0(s.last!.value)) since \(dateShort(s.first!.date))" : "\(ch > 0 ? "Up" : "Down") from \(n0(s.first!.value)) to \(n0(s.last!.value)) since \(dateShort(s.first!.date))"
        }
        return PCard(title: "Fitness", sub: sub) {
            if s.count > 1 {
                Text("Fitness \(n0(s.last!.value)) now").font(.headline)
                LineChartView(points: s, colour: Brand.fitness, say: { n0($0) }, area: true, zero: true)
            } else {
                Text("Needs a few weeks of workouts.").font(.subheadline).foregroundStyle(.secondary)
            }
            Text("Your average daily training effort over 6 weeks, from how long and how hard you train. Steady growth means the training is adding up.").font(.footnote).foregroundStyle(.secondary)
            if d.estimatedShare > 0.3 {
                Text("\(Int((d.estimatedShare * 100).rounded()))% of workouts had no heart rate; their effort is estimated from duration.").font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private var consistency: some View {
        let total = (d.days + 6) / 7
        var byWeek: [String: Int] = [:]
        for w in d.weeks { byWeek[String(w.week.prefix(10))] = w.workouts }
        var cal = Calendar(identifier: .gregorian)
        cal.firstWeekday = 2
        let monday = cal.dateInterval(of: .weekOfYear, for: Date())?.start ?? Date()
        let all = (0..<total).reversed().map { k in byWeek[isoDay(cal.date(byAdding: .weekOfYear, value: -k, to: monday) ?? monday)] ?? 0 }
        let done = all.dropLast()
        let active = done.filter { $0 > 0 }.count
        let avg = done.isEmpty ? 0 : Double(done.reduce(0, +)) / Double(done.count)
        var streak = 0
        for k in all.indices.reversed() {
            if all[k] > 0 { streak += 1 } else if k == all.count - 1 { continue } else { break }
        }
        return PCard(title: "Consistency", how: "Every day you trained, shaded by its effort. Tap one to open it.") {
            Kpis(items: [("Per week", n1(avg)), ("Active weeks", "\(active) of \(done.count)"), ("Weeks in a row", "\(streak)")])
            if let grid, !grid.isEmpty { DayGrid(weeks: grid) { shell.openActivity($0) } }
        }
    }

    private var intensity: some View {
        let total = d.zones.reduce(0) { $0 + $1.seconds }
        let easy = total > 0 ? Int(((d.zones.prefix(2).reduce(0) { $0 + $1.seconds }) / total * 100).rounded()) : 0
        return PCard(title: "Intensity mix", sub: total > 0 ? "\(easy)% easy (zones 1–2) across \(d.zoneWorkouts) workouts. Most plans aim for about 80% easy." : "Needs workouts with heart rate") {
            if total > 0 {
                ZoneBar(zones: d.zones)
                ZoneKeys(zones: d.zones)
            } else {
                Text("No heart-rate time series in this range yet.").font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }
}

/// The zone bar's key: each zone's colour, name and time (the bar itself isn't read aloud).
private struct ZoneKeys: View {
    let zones: [ZoneShare]

    var body: some View {
        Flow(spacing: 10) {
            ForEach(Array(zones.enumerated()), id: \.offset) { i, z in
                HStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 3).fill(Brand.zones[min(i, 4)]).frame(width: 10, height: 10)
                    Text("Z\(z.zone) \(z.name) · \(z.seconds > 0 && z.seconds < 60 ? "<1 min" : duration(z.seconds / 60))").font(.caption)
                }
            }
        }
    }
}

/// Every day of the last weeks as a square, a column a week (Monday on top), newest on the right,
/// shaded by the day's effort; a long range scrolls sideways and opens at the latest week. Tap a
/// day to open its biggest workout.
private struct DayGrid: View {
    let weeks: [GridWeek]
    let open: (String) -> Void

    private var side: CGFloat { weeks.count > 26 ? 13 : 16 }
    private func shade(_ level: Int) -> Color { level == 0 ? Brand.well : Brand.tint.opacity([0.3, 0.5, 0.75, 1][min(level, 4) - 1]) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 3) {
                    ForEach(weeks) { w in
                        VStack(spacing: 3) { ForEach(w.days) { d in square(d) } }
                    }
                }
            }
            // A short range fits, and starts where the card's text does.
            .defaultScrollAnchor(weeks.count > 16 ? UnitPoint.trailing : UnitPoint.leading)
            key
        }
    }

    @ViewBuilder private func square(_ d: GridDay) -> some View {
        let box = RoundedRectangle(cornerRadius: 4, style: .continuous).fill(shade(d.level)).opacity(d.future ? 0.4 : 1).frame(width: side, height: side)
        if let id = d.activity {
            Button { open(id) } label: { box }.buttonStyle(Press()).accessibilityLabel(d.said)
        } else {
            box.accessibilityHidden(true)
        }
    }

    private var key: some View {
        HStack(spacing: 3) {
            Text("Less").padding(.trailing, 3)
            ForEach(0..<5, id: \.self) { k in RoundedRectangle(cornerRadius: 3, style: .continuous).fill(shade(k)).frame(width: 11, height: 11) }
            Text("More").padding(.leading, 3)
        }
        .font(.caption).foregroundStyle(.secondary)
        .accessibilityHidden(true)
    }
}

/// One column of a chart: its label below, how tall, and what it says when touched.
private struct Column: Identifiable { let id: Int; let label: String; let value: Double; let said: String }

/// Columns, one a week or a day; touch one to read it. `lit`: the one under way.
private struct ColumnsView: View {
    let name: String
    let unit: String
    let headline: String
    let columns: [Column]
    var lit: Int?
    var target: Double?
    var height: CGFloat = 150
    @State private var at: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(shown?.said ?? headline).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
            chart
        }
    }

    private var shown: Column? { at.flatMap { k in columns.first { $0.id == k } } }

    private func fill(_ c: Column) -> Color {
        guard let on = at ?? lit else { return Brand.fitness.opacity(0.7) }
        return c.id == on ? Brand.fitness : Brand.fitness.opacity(0.45)
    }

    private var chart: some View {
        Chart {
            ForEach(columns) { c in
                BarMark(x: .value(name, c.label), y: .value(unit, c.value))
                    .foregroundStyle(fill(c))
                    .cornerRadius(4)
            }
            if let t = target {
                RuleMark(y: .value("Target", t))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
                    .foregroundStyle(Color.secondary)
                    .annotation(position: .top, alignment: .leading) { Text("target \(n0(t)) km").font(.caption2).foregroundStyle(.secondary) }
            }
        }
        .chartXAxis { AxisMarks(values: ticks) { _ in AxisValueLabel() } }
        .chartOverlay { proxy in
            GeometryReader { g in
                Rectangle().fill(.clear).contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                        guard let plot = proxy.plotFrame, !columns.isEmpty else { return }
                        let r = g[plot]
                        guard r.width > 0 else { return }
                        // The columns share the plot's width evenly.
                        let k = Int((drag.location.x - r.origin.x) / r.width * CGFloat(columns.count))
                        at = min(columns.count - 1, max(0, k))
                    }.onEnded { _ in at = nil })
            }
        }
        .frame(height: height)
        .drawIn("\(name):\(columns.map(\.value))")
        .accessibilityLabel(name)
    }

    /** Every label when they're few, else the first, the middle and the last. */
    private var ticks: [String] {
        let n = columns.count
        return n <= 8 ? columns.map(\.label) : [columns[0].label, columns[n / 2].label, columns[n - 1].label]
    }
}

private struct ZoneBar: View {
    let zones: [ZoneShare]
    var body: some View {
        let total = max(1, zones.reduce(0) { $0 + $1.seconds })
        GeometryReader { g in
            HStack(spacing: 2) {
                ForEach(Array(zones.enumerated()), id: \.offset) { i, z in
                    if z.seconds > 0 { Rectangle().fill(Brand.zones[min(i, 4)]).frame(width: max(2, (g.size.width - 8) * z.seconds / total)) }
                }
            }
            .clipShape(Capsule())
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}

/// A drawn point: its place, and which unbroken stretch it's on.
private struct Dot: Identifiable { let id: Int; let run: Int; let value: Double }

/// A line over time; touch it to read a point. A point that isn't a number leaves a gap.
private struct LineChartView: View {
    let points: [Point]
    let colour: Color
    let say: (Double) -> String
    var area = false
    var reversed = false
    /** From zero, so a small change looks small. */
    var zero = false
    /** The least the scale spans, for the same reason. */
    var least = 0.0
    /** More words for a touched point. */
    var more: ((Int) -> String)?
    @State private var at: Int?

    private var dots: [Dot] {
        var out: [Dot] = []
        var run = 0
        for (i, p) in points.enumerated() {
            if p.value.isFinite { out.append(Dot(id: i, run: run, value: p.value)) } else { run += 1 }
        }
        return out
    }

    private var read: String {
        guard let i = at, points.indices.contains(i), points[i].value.isFinite else { return " " }
        let words = [dateShort(points[i].date), say(points[i].value), more?(i)].compactMap { $0 }
        return words.joined(separator: " · ")
    }

    private var lines: some View {
        let drawn = dots
        // A point between two gaps has no line to show it.
        let lone: [Dot] = drawn.filter { p in !drawn.contains { $0.run == p.run && $0.id != p.id } }
        let values: [Double] = drawn.map(\.value)
        let middle: Double = ((values.min() ?? 0) + (values.max() ?? 0)) / 2
        let shade = LinearGradient(colors: [colour.opacity(0.25), colour.opacity(0)], startPoint: .top, endPoint: .bottom)
        return Chart {
            ForEach(drawn) { p in
                LineMark(x: .value("i", p.id), y: .value("v", p.value), series: .value("run", p.run))
                    .foregroundStyle(colour)
                    .interpolationMethod(.catmullRom)
            }
            ForEach(lone) { p in
                PointMark(x: .value("i", p.id), y: .value("v", p.value)).symbolSize(20).foregroundStyle(colour)
            }
            if area {
                ForEach(drawn) { p in
                    AreaMark(x: .value("i", p.id), y: .value("v", p.value)).foregroundStyle(shade).interpolationMethod(.catmullRom)
                }
            }
            if least > 0 {
                RuleMark(y: .value("v", middle - least / 2)).foregroundStyle(Color.clear)
                RuleMark(y: .value("v", middle + least / 2)).foregroundStyle(Color.clear)
            }
            if let i = at { RuleMark(x: .value("i", i)).foregroundStyle(Color.secondary.opacity(0.5)) }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(read).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            lines
                .chartXAxis(.hidden)
                .chartYScale(domain: .automatic(includesZero: zero, reversed: reversed))
                .chartYAxis { AxisMarks(values: .automatic(desiredCount: 3)) { v in AxisGridLine(); AxisValueLabel { if let d = v.as(Double.self) { Text(say(d)).font(.caption2) } } } }
                .chartOverlay { proxy in
                    GeometryReader { g in
                        Rectangle().fill(.clear).contentShape(Rectangle())
                            .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                                guard let plot = proxy.plotFrame else { return }
                                if let x: Double = proxy.value(atX: drag.location.x - g[plot].origin.x) { at = min(points.count - 1, max(0, Int(x.rounded()))) }
                            }.onEnded { _ in at = nil })
                    }
                }
                .frame(height: 140)
                .drawIn("line:\(points.map(\.value))")
        }
    }
}

private struct RaceInfoCard: View {
    let r: RaceInfo
    var body: some View {
        let gap = r.predicted.flatMap { p in r.target.map { p - $0 } }
        let sub = (["\(km1(r.km)) km", r.date.map { dateShort($0) + (r.daysToGo.flatMap { $0 >= 0 ? ", \($0) days to go" : nil } ?? "") }].compactMap { $0 }).joined(separator: " · ")
        PCard(title: r.name, sub: sub) {
            Kpis(items: [("Predicted", r.predicted.map(clock) ?? "–"), ("Target", r.target.map(clock) ?? "–"), ("Target pace", r.targetPace.map { "\($0) /km" } ?? "–")])
            Text(note(gap)).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func note(_ gap: Int?) -> String {
        guard let from = r.fromText else { return "A prediction needs a best effort from this year: a synced Strava run of at least a mile." }
        var s = "Predicted from \(from), scaled to the race distance the way race times usually slow over longer distances."
        if let g = gap { s += g <= 0 ? " That's \(clock(-g)) inside your target." : " \(clock(g)) to find before race day." }
        return s
    }
}

/// What your runs say you could race, week by week: a line that falls is getting faster.
private struct RaceShape: View {
    let lines: [ShapeLine]
    let raceKm: Double?
    @State private var pick: Int?

    var body: some View {
        let start = lines.firstIndex { l in raceKm.map { abs(l.metres - $0 * 1000) < 300 } ?? false } ?? lines.firstIndex { $0.name == "10k" } ?? 0
        let l = lines[min(lines.count - 1, pick ?? start)]
        // A week with nothing to go by stays, as a gap in the line.
        let all = l.weeks.map { Point(date: $0.week, value: $0.s ?? .nan) }
        let pts = all.filter { $0.value.isFinite }
        let first = Int(pts.first?.value ?? 0), last = Int(pts.last?.value ?? 0)
        let diff = last - first
        PCard(title: "Race shape", sub: "What your runs say you could race, week by week") {
            Picker("Distance", selection: Binding(get: { pick ?? start }, set: { pick = $0 })) {
                ForEach(Array(lines.enumerated()), id: \.offset) { i, x in Text(x.name).tag(i) }
            }
            .pickerStyle(.segmented)
            Flow(spacing: 4) {
                Text("\(l.name): \(clock(first)) → \(clock(last))").font(.subheadline.weight(.semibold))
                Text(change(diff) + (pts.first.map { " since \(dateShort($0.date))" } ?? "")).font(.subheadline).foregroundStyle(diff <= -5 ? Brand.good : Color.secondary)
            }
            // At least 6% of the time from top to bottom, so 17 seconds on a 10k don't fill the chart.
            LineChartView(points: all, colour: Brand.fitness, say: { clock(Int($0)) }, reversed: true, least: Double(last) * 0.06)
            Text("This week's is from your \(l.from ?? "best") stretch. Easy weeks read slower: it only knows what you've run fast lately.").font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func change(_ diff: Int) -> String {
        abs(diff) < 5 ? "about the same" : "\(clock(abs(diff))) \(diff < 0 ? "faster" : "slower")"
    }
}

/// A figure of the Week, with what it's measured against below.
private struct WeekTile: View {
    let label: String
    let value: String
    var unit: String = ""
    let sub: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption.weight(.medium)).foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.figure(.title2)).lineLimit(1).minimumScaleFactor(0.6)
                if !unit.isEmpty { Text(unit).font(.caption.weight(.medium)).foregroundStyle(.secondary) }
            }
            if !sub.isEmpty { Text(sub).font(.caption2).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.horizontal, 14).padding(.vertical, 12)
        .background(Brand.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// The Week: one week day by day; the arrows step back and forth.
private struct ProgressWeek: View {
    let w: WeekV
    let m: ProgressModel
    let shell: ShellModel

    var body: some View {
        let weeksAgo = dateOf(w.start).map { Int(Date().timeIntervalSince($0) / (7 * 86400)) } ?? 0
        HStack {
            Button { if let p = w.prev { withAnimation(.smooth) { m.weekOf = p } } } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                .buttonStyle(.glass).buttonBorderShape(.circle).disabled(w.prev == nil).accessibilityLabel("Previous week")
            Spacer()
            VStack(spacing: 1) {
                Text(w.current ? "This week" : weeksAgo <= 1 ? "Last week" : "\(weeksAgo) weeks ago").font(.headline)
                Text("\(dateShort(w.start)) – \(dateShort(w.end))").font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button { if let n = w.next { withAnimation(.smooth) { m.weekOf = n } } } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }
                .buttonStyle(.glass).buttonBorderShape(.circle).disabled(w.next == nil).accessibilityLabel("Next week")
        }
        .padding(6)
        .background(Brand.card, in: Capsule())
        HStack(spacing: 8) {
            WeekTile(label: "Distance", value: n1(w.km), unit: "km", sub: against(w.km, w.before.km, "km"))
            WeekTile(label: "Time", value: duration(w.minutes), sub: against(w.minutes / 60, w.before.minutes / 60, "h"))
            // Effort as a share of your usual week; the score only until there's one to measure it by.
            if w.usualLoad > 0 {
                WeekTile(label: "Effort", value: n0(w.load / w.usualLoad * 100), unit: "%", sub: "of your usual week")
            } else {
                WeekTile(label: "Effort", value: n0(w.load), sub: nWorkouts(w.workouts))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        if let p = w.plan {
            Button { shell.go("coach") } label: {
                HStack(spacing: 12) {
                    Image(systemName: "figure.run").foregroundStyle(Brand.onContainer).frame(width: 40, height: 40).background(Brand.container, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    VStack(alignment: .leading, spacing: 1) {
                        ForEach(Array(p.components(separatedBy: "\n").enumerated()), id: \.offset) { i, line in
                            Text(line).font(i == 0 ? Font.subheadline.weight(.semibold) : Font.caption).foregroundStyle(i == 0 ? Color.primary : Color.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                }
                .padding(16)
                .background(Brand.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
            }
            .buttonStyle(Press())
            .foregroundStyle(Color.primary)
        }
        let byKm = w.km > 0
        let rest = w.days.filter { $0.workouts == 0 && !$0.future }.count
        let facts: [String] = [nWorkouts(w.workouts), rest == 1 ? "1 rest day" : "\(rest) rest days", w.climb > 0 ? "\(n0(w.climb)) m climb" : ""].filter { !$0.isEmpty }
        PCard(title: "Day by day", sub: facts.joined(separator: " · ")) {
            ColumnsView(name: "Day by day", unit: byKm ? "km" : "min", headline: byKm ? "\(n1(w.km)) km\(w.current ? " this week" : "")" : duration(w.minutes),
                        columns: columns(byKm), lit: w.days.firstIndex { $0.date == isoDay(Date()) })
        }
        PCard(title: "Workouts") {
            if w.acts.isEmpty {
                Text(w.current ? "Nothing yet this week." : "No workouts this week.").font(.subheadline).foregroundStyle(.secondary)
            }
            ForEach(w.acts) { a in
                Button { shell.openActivity(a.id) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: sportSymbol(a.sport)).foregroundStyle(Brand.onContainer).frame(width: 40, height: 40)
                            .background(Brand.container, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(a.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(a.whenText).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 4)
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(a.big).font(.subheadline.weight(.bold).monospacedDigit())
                            if !a.small.isEmpty { Text(a.small).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(Press())
                .foregroundStyle(Color.primary)
            }
        }
        let total = w.zones.reduce(0) { $0 + $1.seconds }
        PCard(title: "Intensity and sports", sub: total > 0 ? "\(Int(((w.zones.prefix(2).reduce(0) { $0 + $1.seconds }) / total * 100).rounded()))% easy (zones 1–2)" : "No heart rate this week") {
            if total > 0 {
                ZoneBar(zones: w.zones)
                ZoneKeys(zones: w.zones)
            }
            if !w.sports.isEmpty {
                Kpis(items: w.sports.prefix(3).map { s in (sportName(s.sport), s.km > 0 ? "\(n1(s.km)) km" : duration(s.minutes)) })
            }
        }
    }

    private func columns(_ byKm: Bool) -> [Column] {
        w.days.enumerated().map { i, d in
            let what = d.workouts == 0 ? "rest" : "\(nWorkouts(d.workouts)), \(duration(d.minutes))"
            return Column(id: i, label: dayName(d.date), value: byKm ? d.km : d.minutes, said: "\(dayName(d.date)) \(dateShort(d.date)) · \(what)")
        }
    }

    /** Against the week before. A week under way against a whole one says nothing: the week before, as it stands. */
    private func against(_ now: Double, _ before: Double, _ unit: String) -> String {
        if before == 0 { return w.current ? "so far" : "" }
        if w.current { return "so far · week before \(n1(before)) \(unit)" }
        let d = now - before
        if abs(d) < 0.05 { return "same as the week before" }
        return "\(d > 0 ? "+" : "−")\(n1(abs(d))) \(unit) on the week before"
    }

    private func sportName(_ s: String) -> String {
        ["run": "Running", "ride": "Cycling", "swim": "Swimming", "walk": "Walking", "ski": "Skiing", "paddle": "Paddling"][s] ?? s.capitalized
    }
}
