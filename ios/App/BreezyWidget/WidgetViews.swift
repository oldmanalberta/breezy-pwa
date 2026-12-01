import WidgetKit
import SwiftUI

// MARK: - the app's card look
//
// Colours and type follow css/app.css: a tonal surface in place of the sky,
// the accent for headings and curves, Aileron for everything.

struct Theme {
    let scheme: ColorScheme
    /// The app's chosen accent as [light, dark], or nil for the default.
    var tint: [UInt32]? = nil
    /// Drawn over the app's sky (SkyScene) rather than the card surface: the
    /// type goes white like the hero's, and palette colours take their
    /// lighter, dark-mode form, which is the one that reads on a sky.
    var onSky = false
    /// Text size from Edit Widget, multiplied into every font.
    var s: CGFloat = 1
    /// The scheme colours are picked for: always dark on a sky.
    private var mode: ColorScheme { onSky ? .dark : scheme }
    var surface: Color      { scheme == .dark ? Color(hex: 0x171B22) : .white }
    var surface2: Color     { scheme == .dark ? Color(hex: 0x1E232C) : Color(hex: 0xEEF2F7) }
    var ink: Color          { onSky ? .white : scheme == .dark ? Color(hex: 0xE3E6EA) : Color(hex: 0x161A20) }
    var inkVar: Color       { onSky ? .white.opacity(0.8) : scheme == .dark ? Color(hex: 0xA8B0BB) : Color(hex: 0x5A6472) }
    var accent: Color {
        if let t = tint, t.count == 2 { return Color(hex: mode == .dark ? t[1] : t[0]) }
        if onSky { return .white }
        return scheme == .dark ? Color(hex: 0x8AB4F8) : Color(hex: 0x3F6288)
    }
    var outline: Color      { onSky ? .white.opacity(0.28) : scheme == .dark ? Color(hex: 0x333A45) : Color(hex: 0xD6DDE6) }
    /// warnings: the app's red on a card, a lighter coral on a sky
    var warn: Color         { onSky ? Color(hex: 0xFFB4A6) : Color(hex: 0xE4573D) }
    /// A palette's highs and lows (colours 4 and 5) as [light, dark]; nil
    /// without a palette, when both lines take the accent as before.
    var hiTint: [UInt32]? = nil
    var loTint: [UInt32]? = nil
    private func tinted(_ t: [UInt32]?) -> Color? {
        guard let t, t.count == 2 else { return nil }
        return Color(hex: mode == .dark ? t[1] : t[0])
    }
    var hasPalette: Bool { hiTint != nil }
    var hiLine: Color  { tinted(hiTint) ?? accent }
    var loLine: Color  { tinted(loTint) ?? accent.opacity(0.55) }
    var hiLabel: Color { tinted(hiTint) ?? ink }
    var loLabel: Color { tinted(loTint) ?? ink }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255)
    }
}

enum Aileron {
    static func light(_ s: CGFloat) -> Font { .custom("Aileron-Light", size: s) }
    static func regular(_ s: CGFloat) -> Font { .custom("Aileron-Regular", size: s) }
    static func bold(_ s: CGFloat) -> Font { .custom("Aileron-Bold", size: s) }
}

/// The app's own weather art, rasterised from js/icons.js into the asset
/// catalog as wx-<key> and wx-<key>-night.
struct WxIcon: View {
    let key: String
    var night = false
    var size: CGFloat = 27

    var body: some View {
        Image(night ? "wx-\(key)-night" : "wx-\(key)")
            .resizable()
            .interpolation(.high)
            .frame(width: size, height: size)
    }
}

/// "7-DAY FORECAST" with its little glyph, as the card head in the app.
struct CardHead: View {
    let title: String
    let symbol: String
    let theme: Theme

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: symbol).font(.system(size: 12 * theme.s, weight: .bold))
            Text(title.uppercased()).font(Aileron.bold(12 * theme.s)).tracking(1.1)
        }
        .foregroundStyle(theme.accent)
    }
}

/// Shown when the app has never published — the widget is added before the
/// app has been opened, or the App Group is not configured on this build.
struct EmptyState: View {
    let theme: Theme
    var body: some View {
        VStack(spacing: 6) {
            WxIcon(key: "partly", size: 36)
            Text("Open Maple Weather once to fill this in").font(Aileron.regular(12)).multilineTextAlignment(.center)
        }
        .foregroundStyle(theme.inkVar)
        .padding()
    }
}

/// Two polylines with value labels, the way the daily card draws highs and
/// lows across its columns. `cols` is the column pitch the labels sit on.
struct RangeCurve: View {
    let hi: [Int?]
    let lo: [Int?]
    let theme: Theme
    var labelSize: CGFloat = 13
    /// Room kept above and below the line for the labels. The plotting band is
    /// what is left, so it must stay positive or the line comes out upside down.
    var padT: CGFloat = 20
    var padB: CGFloat = 20

    var body: some View {
        GeometryReader { geo in
            let n = max(hi.count, 1)
            let col = geo.size.width / CGFloat(n)
            let vals = (hi + lo).compactMap { $0 }
            let mn = vals.min() ?? 0, mx = max(vals.max() ?? 1, (vals.min() ?? 0) + 1)
            let band = max(geo.size.height - padT - padB, 4)
            let y: (Int) -> CGFloat = { v in
                padT + (1 - CGFloat(v - mn) / CGFloat(mx - mn)) * band
            }
            let x: (Int) -> CGFloat = { i in CGFloat(i) * col + col / 2 }

            ZStack(alignment: .topLeading) {
                line(hi, x: x, y: y).stroke(theme.hiLine, style: .init(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                line(lo, x: x, y: y).stroke(theme.loLine, style: .init(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                ForEach(Array(hi.enumerated()), id: \.offset) { i, v in
                    if let v {
                        Text("\(v)°").font(Aileron.bold(labelSize * theme.s)).foregroundStyle(theme.hiLabel)
                            .position(x: x(i), y: y(v) - 13)
                    }
                }
                ForEach(Array(lo.enumerated()), id: \.offset) { i, v in
                    if let v {
                        Text("\(v)°").font(Aileron.bold(labelSize * theme.s)).foregroundStyle(theme.loLabel)
                            .position(x: x(i), y: y(v) + 13)
                    }
                }
            }
        }
    }

    /// A smooth curve through every reading: monotone cubic (Fritsch–Carlson,
    /// the same as the app's charts), so it bends through each point without
    /// overshooting between two of them.
    private func line(_ arr: [Int?], x: (Int) -> CGFloat, y: (Int) -> CGFloat) -> Path {
        let pts: [CGPoint] = arr.enumerated().compactMap { i, v in
            guard let v else { return nil }
            return CGPoint(x: x(i), y: y(v))
        }
        var p = Path()
        guard let first = pts.first else { return p }
        p.move(to: first)
        let n = pts.count
        if n < 3 {
            for pt in pts.dropFirst() { p.addLine(to: pt) }
            return p
        }
        var h = [CGFloat](repeating: 0, count: n - 1)
        var s = [CGFloat](repeating: 0, count: n - 1)
        for i in 0..<(n - 1) {
            h[i] = pts[i + 1].x - pts[i].x
            s[i] = h[i] != 0 ? (pts[i + 1].y - pts[i].y) / h[i] : 0
        }
        var m = [CGFloat](repeating: 0, count: n)
        m[0] = s[0]
        m[n - 1] = s[n - 2]
        for i in 1..<(n - 1) {
            if s[i - 1] * s[i] <= 0 { m[i] = 0; continue }
            let q = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i])
            let sign: CGFloat = (s[i - 1] > 0 ? 1 : -1) + (s[i] > 0 ? 1 : -1)
            m[i] = sign * min(abs(s[i - 1]), abs(s[i]), 0.5 * abs(q))
        }
        for i in 0..<(n - 1) {
            let dx = h[i] / 3
            p.addCurve(to: pts[i + 1],
                       control1: CGPoint(x: pts[i].x + dx, y: pts[i].y + m[i] * dx),
                       control2: CGPoint(x: pts[i + 1].x - dx, y: pts[i + 1].y - m[i + 1] * dx))
        }
        return p
    }
}

/// One temperature polyline with labels above, the hourly card's spark.
struct SparkCurve: View {
    let temps: [Int?]
    let theme: Theme

    var body: some View {
        // only labels above the line here, so it needs little room below
        RangeCurve(hi: temps, lo: [], theme: theme, labelSize: 12.5, padT: 18, padB: 4)
    }
}

/// Current conditions on one line — temperature, icon, wording, high/low —
/// the way the hero summarises them above the cards.
struct NowLine: View {
    let f: Forecast
    let theme: Theme
    var big: CGFloat = 26

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Text(Fmt.deg(f.current.temp)).font(Aileron.light(big * theme.s)).foregroundStyle(theme.ink)
            WxIcon(key: f.current.condition, night: f.current.night, size: big * 0.95 * theme.s)
            VStack(alignment: .leading, spacing: 0) {
                Text(f.current.text).font(Aileron.bold(12 * theme.s)).foregroundStyle(theme.ink).lineLimit(1)
                Text("H \(Fmt.deg(f.current.hi))  ·  L \(Fmt.deg(f.current.lo))  ·  \(f.place)")
                    .font(Aileron.regular(11 * theme.s)).foregroundStyle(theme.inkVar).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
    }
}

// MARK: - Forecast widget

struct ForecastView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    let entry: BreezyEntry

    var body: some View {
        let o = entry.options
        let theme = Theme(scheme: scheme, tint: entry.forecast?.accent, onSky: o.background == .sky,
                          s: family == .systemSmall ? 1 : family == .systemMedium ? min(o.textScale, 1.06) : o.textScale,
                          hiTint: entry.forecast?.inkHi, loTint: entry.forecast?.inkLo)
        if let f = entry.forecast {
            switch family {
            case .systemSmall: small(f, theme)
            case .systemMedium: medium(f, theme)
            default: large(f, theme)
            }
        } else {
            EmptyState(theme: theme)
        }
    }

    private func dayName(_ d: Forecast.Day, in f: Forecast) -> String {
        if f.isToday(d, at: entry.date) { return "Today" }
        let wd = Fmt.weekday(d.d, tz: f.timeZone)
        return wd.isEmpty ? String((d.label ?? "").prefix(3)) : wd
    }

    /// Current conditions in the card's voice, for the small size.
    /// Current conditions on the app's own sky (see SkyScene), centred, in
    /// white like the hero's type, with a soft shadow to hold it off busy
    /// skies. The palette shows in the highs and lows (colours 4 and 5), in
    /// their dark-mode form — the lighter one, which reads on a sky. What else
    /// it carries comes from Edit Widget; each extra line trims the type a
    /// little so everything still fits the square.
    private func small(_ f: Forecast, _ t: Theme) -> some View {
        let o = entry.options
        let today = f.days(from: entry.date).first(where: { f.isToday($0, at: entry.date) })
        let tomorrow = o.showTomorrow
            ? f.days(from: entry.date).first(where: { !f.isToday($0, at: entry.date) }) : nil
        let sun: (Date, Date)? = o.showSun
            ? today.flatMap { d in d.sunrise.flatMap { r in d.sunset.map { (r, $0) } } } : nil
        let updated: Date? = o.showUpdated
            ? ([f.published, f.fetched].compactMap { $0 }.max() ?? f.updated) : nil
        let extras = [tomorrow != nil, sun != nil, updated != nil, f.alert != nil].filter { $0 }.count
        let shrink: [CGFloat] = [1, 0.93, 0.86, 0.8, 0.75]
        let s: CGFloat = o.textScale * shrink[min(extras, 4)]

        return VStack(spacing: 3 * s) {
            Text(f.place).font(Aileron.bold(12 * s)).foregroundStyle(t.inkVar).lineLimit(1)
            HStack(alignment: .center, spacing: 6 * s) {
                Text(Fmt.deg(f.current.temp)).font(Aileron.light(42 * s)).foregroundStyle(t.ink)
                WxIcon(key: f.current.condition, night: f.current.night, size: 36 * s)
            }
            Text(f.current.text).font(Aileron.bold(15 * s)).foregroundStyle(t.ink)
                .lineLimit(1).minimumScaleFactor(0.75)
            HStack(spacing: 0) {
                Text("H \(Fmt.deg(f.current.hi))").foregroundStyle(t.hasPalette ? t.hiLabel : t.ink)
                Text("  ·  ").foregroundStyle(t.inkVar)
                Text("L \(Fmt.deg(f.current.lo))").foregroundStyle(t.hasPalette ? t.loLabel : t.ink)
            }
            .font(Aileron.bold(13 * s))
            if let d = tomorrow {
                HStack(spacing: 5 * s) {
                    Text("Tomorrow").foregroundStyle(t.inkVar)
                    WxIcon(key: d.condition, size: 15 * s)
                    Text(Fmt.deg(d.hi)).foregroundStyle(t.hasPalette ? t.hiLabel : t.ink)
                    Text(Fmt.deg(d.lo)).foregroundStyle(t.hasPalette ? t.loLabel : t.inkVar)
                }
                .font(Aileron.bold(11.5 * s)).lineLimit(1).minimumScaleFactor(0.7)
                .padding(.top, 2 * s)
            }
            if let sun {
                HStack(spacing: 9 * s) {
                    Label(Fmt.time(sun.0, tz: f.timeZone), systemImage: "sunrise.fill")
                    Label(Fmt.time(sun.1, tz: f.timeZone), systemImage: "sunset.fill")
                }
                .labelStyle(TightLabel(gap: 3 * s))
                .font(Aileron.regular(11 * s)).foregroundStyle(t.ink.opacity(0.9))
                .lineLimit(1).minimumScaleFactor(0.7)
            }
            if let u = updated {
                Text("Updated \(Fmt.time(u, tz: f.timeZone))")
                    .font(Aileron.regular(10 * s)).foregroundStyle(t.inkVar).lineLimit(1)
            }
            if let a = f.alert {
                Text(a).font(Aileron.bold(11 * s)).foregroundStyle(t.warn)
                    .lineLimit(1).minimumScaleFactor(0.7)
            }
        }
        .multilineTextAlignment(.center)
        .skyShadow(t)
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    }

    /// The whole week in the 2×4: current conditions on the head row, then
    /// seven tight columns with the high/low curve through them.
    private func medium(_ f: Forecast, _ t: Theme) -> some View {
        let days = Array(f.days(from: entry.date).prefix(7))
        return VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .center, spacing: 6) {
                CardHead(title: "\(days.count)-day forecast", symbol: "calendar", theme: t)
                Spacer(minLength: 4)
                Text(Fmt.deg(f.current.temp)).font(Aileron.light(19 * t.s)).foregroundStyle(t.ink)
                WxIcon(key: f.current.condition, night: f.current.night, size: 19)
                Text(f.current.text).font(Aileron.bold(11 * t.s)).foregroundStyle(t.inkVar).lineLimit(1)
            }
            HStack(spacing: 0) {
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    VStack(spacing: 1) {
                        Text(dayName(d, in: f)).font(Aileron.bold(11 * t.s)).foregroundStyle(f.isToday(d, at: entry.date) ? t.accent : t.ink)
                        WxIcon(key: d.condition, size: 22)
                    }
                    .lineLimit(1).minimumScaleFactor(0.7)
                    .frame(maxWidth: .infinity)
                }
            }
            RangeCurve(hi: days.map { $0.hi }, lo: days.map { $0.lo }, theme: t, labelSize: 11)
                .frame(height: ExtrasLine.wanted(f, entry.options) ? 60 : 74)
            HStack(spacing: 0) {
                ForEach(Array(days.enumerated()), id: \.offset) { _, d in
                    Text(d.pop.map { $0 > 5 ? "\($0)%" : " " } ?? " ").font(Aileron.bold(10 * t.s)).foregroundStyle(t.accent)
                        .frame(maxWidth: .infinity)
                }
            }
            ExtrasLine(f: f, date: entry.date, options: entry.options, theme: t)
        }
        .skyShadow(t)
        .padding(.horizontal, 12).padding(.vertical, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// The 4×4: the daily card, then the hourly strip beneath it.
    private func large(_ f: Forecast, _ t: Theme) -> some View {
        let days = Array(f.days(from: entry.date).prefix(7))
        let hours = f.hours(from: entry.date, count: 6)
        return VStack(alignment: .leading, spacing: 3) {
            CardHead(title: "\(days.count)-day forecast", symbol: "calendar", theme: t)
            NowLine(f: f, theme: t, big: 24)
                .padding(.top, 2).padding(.bottom, ExtrasLine.wanted(f, entry.options) ? 6 : 12)   // room between now and the week
            HStack(spacing: 0) {
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    VStack(spacing: 1) {
                        Text(dayName(d, in: f)).font(Aileron.bold(12 * t.s)).foregroundStyle(f.isToday(d, at: entry.date) ? t.accent : t.ink)
                        Text(Fmt.monthDay(d.d, tz: f.timeZone)).font(Aileron.regular(9.5 * t.s)).foregroundStyle(t.inkVar)
                        WxIcon(key: d.condition, size: 24)
                    }
                    .lineLimit(1).minimumScaleFactor(0.75)
                    .frame(maxWidth: .infinity)
                }
            }
            RangeCurve(hi: days.map { $0.hi }, lo: days.map { $0.lo }, theme: t, labelSize: 12)
                .frame(height: ExtrasLine.wanted(f, entry.options) ? 72 : 80)
            HStack(spacing: 0) {
                ForEach(Array(days.enumerated()), id: \.offset) { _, d in
                    HStack(spacing: 3) {
                        WxIcon(key: d.condition, night: true, size: 18).opacity(0.72)
                        Text(d.pop.map { $0 > 5 ? "\($0)%" : "" } ?? "").font(Aileron.bold(10 * t.s)).foregroundStyle(t.accent)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            if let a = f.alert {
                Text(a).font(Aileron.bold(11 * t.s)).foregroundStyle(t.warn).lineLimit(1)
            }
            Rectangle().fill(t.outline).frame(height: 1).padding(.top, 6).padding(.bottom, 4)
            CardHead(title: "Hourly forecast", symbol: "clock", theme: t)
            HourStrip(f: f, hours: hours, theme: t, firstIsNow: true, sparkHeight: 36, iconSize: 20)
            Spacer(minLength: 0)
            ExtrasLine(f: f, date: entry.date, options: entry.options, theme: t)
        }
        .skyShadow(t)
        .padding(.horizontal, 12).padding(.vertical, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

// MARK: - Hourly widget

struct HourlyView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    let entry: BreezyEntry

    var body: some View {
        let o = entry.options
        let t = Theme(scheme: scheme, tint: entry.forecast?.accent, onSky: o.background == .sky, s: o.textScale,
                      hiTint: entry.forecast?.inkHi, loTint: entry.forecast?.inkLo)
        if let f = entry.forecast {
            let hours = f.hours(from: entry.date, count: family == .systemLarge ? 12 : 6)
            let extra = ExtrasLine.wanted(f, o)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .center, spacing: 6) {
                    CardHead(title: "Hourly forecast", symbol: "clock", theme: t)
                    Spacer(minLength: 4)
                    Text(Fmt.deg(f.current.temp)).font(Aileron.light(19 * t.s)).foregroundStyle(t.ink)
                    WxIcon(key: f.current.condition, night: f.current.night, size: 19 * t.s)
                }
                HourStrip(f: f, hours: Array(hours.prefix(6)), theme: t, firstIsNow: true,
                          sparkHeight: family == .systemMedium && extra ? 40 : 52)
                if family == .systemLarge && hours.count > 6 {
                    HourStrip(f: f, hours: Array(hours.dropFirst(6)), theme: t, firstIsNow: false)
                }
                Spacer(minLength: 0)
                ExtrasLine(f: f, date: entry.date, options: o, theme: t)
            }
            .skyShadow(t)
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            EmptyState(theme: t)
        }
    }

}

/// The hourly card's shape: temperature spark with labels, then the icon,
/// chance of precipitation, and the hour under each column.
struct HourStrip: View {
    let f: Forecast
    let hours: [Forecast.Hour]
    let theme: Theme
    var firstIsNow = true
    var sparkHeight: CGFloat = 52
    var iconSize: CGFloat = 28

    var body: some View {
        VStack(spacing: 0) {
            SparkCurve(temps: hours.map { $0.temp }, theme: theme).frame(height: sparkHeight)
            HStack(spacing: 0) {
                ForEach(Array(hours.enumerated()), id: \.offset) { i, h in
                    VStack(spacing: 1) {
                        WxIcon(key: h.condition, night: h.night, size: iconSize)
                        Text(h.pop.map { $0 > 5 ? "\($0)%" : " " } ?? " ").font(Aileron.bold(10.5 * theme.s)).foregroundStyle(theme.accent)
                        Text(firstIsNow && i == 0 ? "Now" : Fmt.hour(h.t, tz: f.timeZone))
                            .font(Aileron.bold(11 * theme.s)).foregroundStyle(firstIsNow && i == 0 ? theme.accent : theme.inkVar)
                    }
                    .lineLimit(1).minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity)
                }
            }
        }
    }
}

// MARK: - Lock Screen

struct LockView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BreezyEntry

    var body: some View {
        let f = entry.forecast ?? .sample
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: WeatherSymbol.name(f.current.condition, night: f.current.night))
                        .font(.system(size: 16))
                    Text(Fmt.deg(f.current.temp)).font(.system(size: 15, weight: .semibold, design: .rounded))
                }
            }
        case .accessoryInline:
            Text("\(Image(systemName: WeatherSymbol.name(f.current.condition, night: f.current.night))) \(Fmt.deg(f.current.temp)) \(f.current.text)")
        default:
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    Image(systemName: WeatherSymbol.name(f.current.condition, night: f.current.night))
                    Text(f.place).fontWeight(.semibold)
                }
                .font(.caption)
                Text("\(Fmt.deg(f.current.temp)) \(f.current.text)").font(.headline)
                Text("H \(Fmt.deg(f.current.hi))  L \(Fmt.deg(f.current.lo))").font(.caption)
            }
            .lineLimit(1)
        }
    }
}

/// An icon and its text with a set gap, smaller than Label's default.
struct TightLabel: LabelStyle {
    var gap: CGFloat = 3
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: gap) { configuration.icon; configuration.title }
    }
}

/// The optional footer on the medium and large widgets: today's sunrise and
/// sunset, and when the forecast was last refreshed. Empty unless one of them
/// is switched on in Edit Widget.
struct ExtrasLine: View {
    let f: Forecast
    let date: Date
    let options: WidgetOptions
    let theme: Theme

    static func wanted(_ f: Forecast, _ o: WidgetOptions) -> Bool { o.showSun || o.showUpdated }

    var body: some View {
        let today = f.days(from: date).first(where: { f.isToday($0, at: date) })
        let s = theme.s
        if Self.wanted(f, options) {
            HStack(spacing: 10 * s) {
                if options.showSun, let r = today?.sunrise, let st = today?.sunset {
                    Label(Fmt.time(r, tz: f.timeZone), systemImage: "sunrise.fill")
                    Label(Fmt.time(st, tz: f.timeZone), systemImage: "sunset.fill")
                }
                Spacer(minLength: 4)
                if options.showUpdated {
                    let u = [f.published, f.fetched].compactMap { $0 }.max() ?? f.updated
                    Text("Updated \(Fmt.time(u, tz: f.timeZone))")
                }
            }
            .labelStyle(TightLabel(gap: 3 * s))
            .font(Aileron.regular(10 * s)).foregroundStyle(theme.inkVar)
            .lineLimit(1).minimumScaleFactor(0.7)
        }
    }
}

extension View {
    /// The hero's soft shadow under type on a sky; nothing on a card.
    @ViewBuilder func skyShadow(_ t: Theme) -> some View {
        if t.onSky { self.shadow(color: .black.opacity(0.35), radius: 3, x: 0, y: 1) } else { self }
    }
}
