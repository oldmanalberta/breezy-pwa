import SwiftUI
import WidgetKit

// MARK: - the app's sky, for the small widget
//
// The same gradient the app paints behind the temperature, chosen from the
// current condition and day/night, with the palette's sky colour (colour 1)
// blended in exactly as js/app.js does — and over it a still frame of the
// app's background effect: cloud, rain, snow, fog, stars or the sun's glow,
// plus the season's touch on a fair day. Worked out here from the forecast
// the widget holds, not sent from the app, because the widget refreshes its
// own forecast between app launches and the sky has to follow it.

enum WidgetSky {
    // mirrors SKY_DAY / SKY_NIGHT in js/icons.js
    static let day: [String: [UInt32]] = [
        "clear": [0x2E6FD4, 0x4E96E8, 0x8FC4F2], "mainlyclear": [0x3172CE, 0x5B9AE0, 0x9AC6EE],
        "partly": [0x3B76BE, 0x6A9CCF, 0xA6C4DE], "cloudy": [0x4A6076, 0x6C8298, 0x9BAAB9],
        "overcast": [0x48566A, 0x6A7686, 0x95A0AE], "fog": [0x5C6874, 0x828C97, 0xAEB6BE],
        "haze": [0x7A7460, 0xA79B7C, 0xCDC3A4], "drizzle": [0x3C5470, 0x587189, 0x8497AB],
        "rain": [0x2F4560, 0x47617C, 0x71879E], "heavyrain": [0x233649, 0x375065, 0x5B7387],
        "rainshower": [0x37567C, 0x557496, 0x8AA3BB], "freezing": [0x405A78, 0x5D7A96, 0x8EA4B8],
        "sleet": [0x48607A, 0x67809A, 0x95A9BC], "snow": [0x5A6B80, 0x7E8FA3, 0xB0BDC9],
        "heavysnow": [0x4C5C6F, 0x6E7F92, 0xA0AEBC], "snowshower": [0x55697F, 0x7A8DA2, 0xACB9C6],
        "thunder": [0x2A2C42, 0x454764, 0x6B6D8B], "thunderrain": [0x252A3E, 0x3F4560, 0x646A86],
        "hail": [0x33445C, 0x4E6178, 0x7A8B9E], "wind": [0x43647E, 0x63849C, 0x95AEC0],
        "smoke": [0x6A5B4E, 0x8E7C6C, 0xB5A493],
    ]
    static let night: [String: [UInt32]] = [
        "clear": [0x0B1533, 0x152449, 0x2C3E6B], "mainlyclear": [0x0C1734, 0x182749, 0x31446E],
        "partly": [0x111B36, 0x1F2C4B, 0x39496D], "cloudy": [0x161B28, 0x252C3D, 0x3D4557],
        "overcast": [0x14181F, 0x212733, 0x363D4B], "fog": [0x1A1E24, 0x2A2F37, 0x434A54],
        "haze": [0x1E1B18, 0x2F2A24, 0x484034], "drizzle": [0x111A28, 0x1E2A3C, 0x344257],
        "rain": [0x0D1521, 0x1A2534, 0x2E3D50], "heavyrain": [0x0A111B, 0x151E2C, 0x273347],
        "rainshower": [0x101B2C, 0x1D2B41, 0x33445E], "freezing": [0x131E2C, 0x212F41, 0x38485C],
        "sleet": [0x151F2C, 0x233043, 0x3A4A5D], "snow": [0x1A2230, 0x2A3442, 0x454F5E],
        "heavysnow": [0x161E2A, 0x252F3C, 0x3E4857], "snowshower": [0x182130, 0x283242, 0x424C5C],
        "thunder": [0x100F1E, 0x1E1D33, 0x34324F], "thunderrain": [0x0D0D19, 0x1A192C, 0x2E2C46],
        "hail": [0x101825, 0x1D2736, 0x333F52], "wind": [0x121E29, 0x20303E, 0x374A5B],
        "smoke": [0x1C1813, 0x2C251D, 0x443A2E],
    ]

    static func mix(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        func ch(_ v: UInt32, _ s: UInt32) -> Double { Double((v >> s) & 0xFF) }
        func m(_ s: UInt32) -> UInt32 { UInt32((ch(a, s) + (ch(b, s) - ch(a, s)) * t).rounded()) }
        return (m(16) << 16) | (m(8) << 8) | m(0)
    }

    /// The hero's three gradient stops for this forecast.
    static func colours(_ f: Forecast) -> [Color] {
        let table = f.current.night ? night : day
        var g = table[f.current.condition] ?? table["cloudy"]!
        if let p = f.palSky {
            // as paletteSky() in js/app.js: deepened, strongest at the top
            let tone = mix(p, 0x0B1530, 0.35)
            g = zip(g, [0.55, 0.42, 0.3]).map { mix($0, tone, $1) }
        }
        return g.map { Color(hex: $0) }
    }

    // MARK: what to draw — mirrors fxKind() in icons.js and seasonOf() in fx.js

    enum Base { case sun, stars, clouds, fog, haze, rain, sleet, snow, hail }
    enum Touch { case none, sparkle, leaves, lateLeaves, spring, fireflies }

    static func base(_ c: Forecast.Current) -> Base {
        switch c.condition {
        case "rain", "heavyrain", "drizzle", "rainshower", "thunderrain": return .rain
        case "snow", "heavysnow", "snowshower": return .snow
        case "sleet", "freezing": return .sleet
        case "hail": return .hail
        case "clear", "mainlyclear": return c.night ? .stars : .sun
        case "fog": return .fog
        case "haze", "smoke": return .haze
        default: return .clouds
        }
    }

    static func season(month: Int, temp: Int?, lat: Double?) -> String {
        let m = (lat ?? 1) >= 0 ? month : ((month + 5) % 12) + 1
        let t = temp ?? 10
        if m == 12 || m <= 2 { return t >= 12 ? "spring" : "winter" }
        if m <= 5 { return t <= 0 || (m == 3 && t < 3) ? "winter" : "spring" }
        if m <= 8 { return "summer" }
        if m == 11 { return t <= 3 ? "winter" : "latefall" }
        if m == 10 && t <= -3 { return "winter" }
        return "fall"
    }

    /// The season's touch, on a fair sky only — the weather comes first.
    static func touch(_ f: Forecast, base: Base, at date: Date) -> Touch {
        guard [.sun, .stars, .clouds].contains(base) else { return .none }
        let c = f.current
        let month = Calendar.current.component(.month, from: date)
        let s = season(month: month, temp: c.temp, lat: f.lat)
        let fair = ["clear", "mainlyclear", "partly"].contains(c.condition)
        let t = c.temp ?? 10
        switch s {
        case "winter": return base == .sun ? .sparkle : .none
        case "spring": return fair && !c.night && t > 3 ? .spring : .none
        case "summer": return c.night && t > 12 && fair ? .fireflies : .none
        case "fall": return t < 18 ? .leaves : .none
        case "latefall": return .lateLeaves
        default: return .none
        }
    }
}

/// A small deterministic random source, so the scene holds still between
/// redraws of the same hour instead of reshuffling every time iOS asks.
private struct Seeded {
    var state: UInt64
    mutating func next() -> Double {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return Double(z ^ (z >> 31)) / Double(UInt64.max)
    }
    mutating func r(_ a: Double, _ b: Double) -> Double { a + (b - a) * next() }
}

struct SkyScene: View {
    let forecast: Forecast
    let date: Date

    var body: some View {
        let base = WidgetSky.base(forecast.current)
        let touch = WidgetSky.touch(forecast, base: base, at: date)
        ZStack {
            LinearGradient(colors: WidgetSky.colours(forecast),
                           startPoint: UnitPoint(x: 0.4, y: 0), endPoint: UnitPoint(x: 0.6, y: 1))
            Canvas { ctx, size in
                let hour = UInt64(date.timeIntervalSince1970 / 3600)
                // String.hashValue changes every launch; this doesn't
                let placeKey = forecast.place.unicodeScalars.reduce(UInt64(0)) { $0 &* 31 &+ UInt64($1.value) }
                var rng = Seeded(state: hour &* 2654435761 &+ placeKey)
                draw(base, &ctx, size, &rng)
                if forecast.current.condition.hasPrefix("thunder") { bolt(&ctx, size, &rng) }
                draw(touch, &ctx, size, &rng)
            }
        }
    }

    // MARK: weather

    private func draw(_ base: WidgetSky.Base, _ ctx: inout GraphicsContext, _ s: CGSize, _ rng: inout Seeded) {
        let W = s.width, H = s.height
        switch base {
        case .sun:
            let c = CGPoint(x: W * 0.82, y: H * 0.1), R = max(W, H) * 0.7
            ctx.fill(Path(CGRect(origin: .zero, size: s)), with: .radialGradient(
                Gradient(colors: [Color(red: 1, green: 0.93, blue: 0.67).opacity(0.34),
                                  Color(red: 1, green: 0.88, blue: 0.59).opacity(0.10), .clear]),
                center: c, startRadius: 0, endRadius: R))
        case .stars:
            for _ in 0..<26 {
                let r = rng.r(0.5, 1.3)
                let p = CGPoint(x: rng.r(0, W), y: rng.r(0, H * 0.75))
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)),
                         with: .color(.white.opacity(rng.r(0.3, 0.85))))
            }
        case .clouds, .fog, .haze:
            let fog = base != .clouds
            var c = ctx
            c.addFilter(.blur(radius: fog ? 9 : 7))
            let tint: Color = base == .haze ? Color(red: 0.95, green: 0.85, blue: 0.69) : .white
            for _ in 0..<(fog ? 6 : 4) {
                let w = rng.r(W * 0.5, W * 1.1), h = rng.r(fog ? 22 : 18, fog ? 46 : 38)
                let p = CGPoint(x: rng.r(-W * 0.3, W * 0.7), y: rng.r(H * (fog ? 0.1 : 0.04), H * (fog ? 0.95 : 0.6)))
                c.fill(Path(ellipseIn: CGRect(x: p.x, y: p.y, width: w, height: h)),
                       with: .color(tint.opacity(rng.r(fog ? 0.14 : 0.10, fog ? 0.24 : 0.18))))
            }
        case .rain, .sleet:
            let n = forecast.current.condition == "drizzle" ? 18 : forecast.current.condition == "heavyrain" ? 46 : 32
            for _ in 0..<n {
                let x = rng.r(-W * 0.1, W * 1.1), y = rng.r(-10, H), l = rng.r(8, 16)
                var p = Path(); p.move(to: CGPoint(x: x, y: y)); p.addLine(to: CGPoint(x: x - l * 0.3, y: y + l))
                ctx.stroke(p, with: .color(Color(red: 0.81, green: 0.89, blue: 0.97).opacity(rng.r(0.3, 0.6))),
                           style: StrokeStyle(lineWidth: 1.2, lineCap: .round))
            }
            if base == .sleet { pellets(&ctx, s, &rng, 10, 1.6) }
        case .hail:
            pellets(&ctx, s, &rng, 22, 2.2)
        case .snow:
            for _ in 0..<30 {
                let r = rng.r(1, 2.6)
                let p = CGPoint(x: rng.r(0, W), y: rng.r(0, H))
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)),
                         with: .color(.white.opacity(rng.r(0.5, 0.9))))
            }
            for _ in 0..<3 { crystal(&ctx, CGPoint(x: rng.r(0, W), y: rng.r(0, H)), rng.r(4.5, 7), rng.r(0, .pi), 0.7) }
        }
    }

    private func pellets(_ ctx: inout GraphicsContext, _ s: CGSize, _ rng: inout Seeded, _ n: Int, _ r: Double) {
        for _ in 0..<n {
            let p = CGPoint(x: rng.r(0, s.width), y: rng.r(0, s.height))
            ctx.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)),
                     with: .color(.white.opacity(rng.r(0.55, 0.9))))
        }
    }

    private func bolt(_ ctx: inout GraphicsContext, _ s: CGSize, _ rng: inout Seeded) {
        let W = Double(s.width), H = Double(s.height)
        var x = rng.r(W * 0.55, W * 0.85), y = 0.0
        var p = Path(); p.move(to: CGPoint(x: x, y: y))
        while y < H * 0.4 { x += rng.r(-7, 7); y += rng.r(6, 12); p.addLine(to: CGPoint(x: x, y: y)) }
        ctx.stroke(p, with: .color(.white.opacity(0.75)), style: StrokeStyle(lineWidth: 1.4, lineJoin: .round))
    }

    private func crystal(_ ctx: inout GraphicsContext, _ c: CGPoint, _ size: Double, _ rot: Double, _ alpha: Double) {
        var p = Path()
        for i in 0..<6 {
            let a = rot + Double(i) * .pi / 3
            let tip = CGPoint(x: c.x + cos(a) * size, y: c.y + sin(a) * size)
            p.move(to: c); p.addLine(to: tip)
            let mid = CGPoint(x: c.x + cos(a) * size * 0.55, y: c.y + sin(a) * size * 0.55)
            for d in [-0.5, 0.5] {
                p.move(to: mid)
                p.addLine(to: CGPoint(x: mid.x + cos(a + d) * size * 0.3, y: mid.y + sin(a + d) * size * 0.3))
            }
        }
        ctx.stroke(p, with: .color(.white.opacity(alpha)), style: StrokeStyle(lineWidth: 0.9, lineCap: .round))
    }

    // MARK: the season's touch

    private static let fall: [UInt32] = [0xE8762C, 0xD9472B, 0xF2B33D, 0xB5562A, 0xE89B2F]
    private static let lateFall: [UInt32] = [0x8A5A32, 0xA0683A, 0x6E4A2C, 0xB07A44]
    private static let spring: [UInt32] = [0x9FD98A, 0x7CCB6A, 0xB6E39A, 0x6DBF5A, 0xFFD3E2, 0xFFFFFF]

    private func draw(_ touch: WidgetSky.Touch, _ ctx: inout GraphicsContext, _ s: CGSize, _ rng: inout Seeded) {
        let W = s.width, H = s.height
        switch touch {
        case .none: break
        case .sparkle:
            for _ in 0..<9 {
                let p = CGPoint(x: rng.r(0, W), y: rng.r(0, H * 0.65)), k = rng.r(2, 3.6)
                var g = Path()
                g.move(to: CGPoint(x: p.x - k, y: p.y)); g.addLine(to: CGPoint(x: p.x + k, y: p.y))
                g.move(to: CGPoint(x: p.x, y: p.y - k)); g.addLine(to: CGPoint(x: p.x, y: p.y + k))
                ctx.stroke(g, with: .color(.white.opacity(rng.r(0.5, 0.95))), lineWidth: 0.9)
            }
        case .leaves, .lateLeaves, .spring:
            let pal = touch == .leaves ? Self.fall : touch == .lateLeaves ? Self.lateFall : Self.spring
            let n = touch == .lateLeaves ? 4 : 7
            for _ in 0..<n {
                let c = pal[Int(rng.next() * Double(pal.count)) % pal.count]
                let len = rng.r(4.5, 7.5), wid = len * 0.7
                let p = CGPoint(x: rng.r(0, W), y: rng.r(0, H))
                var leaf = Path()
                leaf.move(to: CGPoint(x: 0, y: -len))
                leaf.addQuadCurve(to: CGPoint(x: 0, y: len), control: CGPoint(x: wid, y: 0))
                leaf.addQuadCurve(to: CGPoint(x: 0, y: -len), control: CGPoint(x: -wid, y: 0))
                let t = CGAffineTransform(translationX: p.x, y: p.y).rotated(by: rng.r(0, .pi * 2))
                ctx.fill(leaf.applying(t), with: .color(Color(hex: c).opacity(0.85)))
            }
        case .fireflies:
            for _ in 0..<7 {
                let p = CGPoint(x: rng.r(0, W), y: rng.r(H * 0.15, H * 0.6)), r = 6.0
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)),
                         with: .radialGradient(Gradient(colors: [Color(red: 0.9, green: 1, blue: 0.55).opacity(0.85), .clear]),
                                               center: p, startRadius: 0, endRadius: r))
            }
        }
    }
}
