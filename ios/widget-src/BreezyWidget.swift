import WidgetKit
import SwiftUI
import AppIntents

// MARK: - options (long-press the widget → Edit Widget)

enum WidgetTextSize: String, AppEnum {
    case smaller, standard, larger
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Text size"
    static let caseDisplayRepresentations: [WidgetTextSize: DisplayRepresentation] = [
        .smaller: "Smaller", .standard: "Standard", .larger: "Larger",
    ]
    var scale: CGFloat { self == .smaller ? 0.88 : self == .larger ? 1.12 : 1 }
}

enum WidgetBackground: String, AppEnum {
    case sky, card
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Background"
    static let caseDisplayRepresentations: [WidgetBackground: DisplayRepresentation] = [
        .sky: "Sky (current weather)", .card: "Card",
    ]
}

/// The options every Home Screen widget reads, whichever intent they came
/// from. The defaults are what a widget shows before it is edited.
struct WidgetOptions {
    var background: WidgetBackground = .sky
    var textScale: CGFloat = 1
    var showTomorrow = false
    var showSun = false
    var showUpdated = false
}

/// Edit Widget for Forecast. "Tomorrow" only fits the small size; the
/// medium and large already carry the week.
struct ForecastConfig: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Forecast"
    static let description = IntentDescription("Choose the background and what the widget shows.")

    @Parameter(title: "Background", default: .sky)
    var background: WidgetBackground

    @Parameter(title: "Text size", default: .standard)
    var textSize: WidgetTextSize

    @Parameter(title: "Tomorrow's forecast", default: false)
    var showTomorrow: Bool

    @Parameter(title: "Sunrise and sunset", default: false)
    var showSun: Bool

    @Parameter(title: "Last updated", default: false)
    var showUpdated: Bool

    var options: WidgetOptions {
        WidgetOptions(background: background, textScale: textSize.scale,
                      showTomorrow: showTomorrow, showSun: showSun, showUpdated: showUpdated)
    }
}

struct HourlyConfig: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Hourly"
    static let description = IntentDescription("Choose the background and what the widget shows.")

    @Parameter(title: "Background", default: .sky)
    var background: WidgetBackground

    @Parameter(title: "Text size", default: .standard)
    var textSize: WidgetTextSize

    @Parameter(title: "Sunrise and sunset", default: false)
    var showSun: Bool

    @Parameter(title: "Last updated", default: false)
    var showUpdated: Bool

    var options: WidgetOptions {
        WidgetOptions(background: background, textScale: textSize.scale,
                      showSun: showSun, showUpdated: showUpdated)
    }
}

// MARK: - timeline

struct BreezyEntry: TimelineEntry {
    let date: Date
    let forecast: Forecast?
    var options = WidgetOptions()
}

/// One provider serves every widget. The app republishes on each paint and
/// asks WidgetKit to reload. Between launches the widget fetches its own
/// copy from Open-Meteo once the data is half an hour old, so the week and
/// the hours keep moving even if the app isn't opened for days.
struct BreezyProvider: TimelineProvider {
    func placeholder(in context: Context) -> BreezyEntry {
        BreezyEntry(date: Date(), forecast: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (BreezyEntry) -> Void) {
        completion(BreezyEntry(date: Date(), forecast: Forecast.load() ?? .sample))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<BreezyEntry>) -> Void) {
        let loaded = Forecast.load()
        guard let saved = loaded, saved.lat != nil, saved.age > Forecast.staleAfter else {
            completion(Self.timeline(loaded))
            return
        }
        Task {
            let fresh = await saved.refreshed()
            fresh?.save()
            completion(Self.timeline(fresh ?? saved))
        }
    }

    /// The saved forecast, refreshed from Open-Meteo first when it is stale.
    static func current() async -> Forecast? {
        let loaded = Forecast.load()
        guard let saved = loaded, saved.lat != nil, saved.age > Forecast.staleAfter else { return loaded }
        let fresh = await saved.refreshed()
        fresh?.save()
        return fresh ?? saved
    }

    /// Now, then the top of each of the next six hours so the strip rolls
    /// forward; WidgetKit asks again in half an hour for fresher data.
    static func timeline(_ forecast: Forecast?, options: WidgetOptions = WidgetOptions()) -> Timeline<BreezyEntry> {
        let now = Date()
        let cal = Calendar.current
        var entries = [BreezyEntry(date: now, forecast: forecast, options: options)]
        if let top = cal.dateInterval(of: .hour, for: now)?.end {
            for i in 0..<6 {
                entries.append(BreezyEntry(date: top.addingTimeInterval(Double(i) * 3600), forecast: forecast, options: options))
            }
        }
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(Forecast.staleAfter)))
    }
}

/// The Forecast widget's provider: the same data, plus the options chosen in
/// Edit Widget.
struct ForecastProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BreezyEntry {
        BreezyEntry(date: Date(), forecast: .sample)
    }

    func snapshot(for configuration: ForecastConfig, in context: Context) async -> BreezyEntry {
        BreezyEntry(date: Date(), forecast: Forecast.load() ?? .sample, options: configuration.options)
    }

    func timeline(for configuration: ForecastConfig, in context: Context) async -> Timeline<BreezyEntry> {
        BreezyProvider.timeline(await BreezyProvider.current(), options: configuration.options)
    }
}

struct HourlyProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BreezyEntry {
        BreezyEntry(date: Date(), forecast: .sample)
    }

    func snapshot(for configuration: HourlyConfig, in context: Context) async -> BreezyEntry {
        BreezyEntry(date: Date(), forecast: Forecast.load() ?? .sample, options: configuration.options)
    }

    func timeline(for configuration: HourlyConfig, in context: Context) async -> Timeline<BreezyEntry> {
        BreezyProvider.timeline(await BreezyProvider.current(), options: configuration.options)
    }
}

/// The card surface the app draws every block on, so the widget reads as a
/// Breezy card lifted onto the Home Screen rather than a weather-app tile.
struct CardBackground: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View { Theme(scheme: scheme).surface }
}

/// The app's sky for the current weather, or the plain card surface when
/// that is picked in Edit Widget (or before the app has published).
struct WidgetBackdrop: View {
    let entry: BreezyEntry
    var body: some View {
        if entry.options.background == .sky, let f = entry.forecast {
            SkyScene(forecast: f, date: entry.date)
        } else {
            CardBackground()
        }
    }
}

// MARK: - widgets

struct ForecastWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BreezyForecast", intent: ForecastConfig.self, provider: ForecastProvider()) { entry in
            ForecastView(entry: entry)
                .containerBackground(for: .widget) { WidgetBackdrop(entry: entry) }
        }
        .configurationDisplayName("Forecast")
        .description("Current conditions and the days ahead.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct HourlyWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BreezyHourly", intent: HourlyConfig.self, provider: HourlyProvider()) { entry in
            HourlyView(entry: entry)
                .containerBackground(for: .widget) { WidgetBackdrop(entry: entry) }
        }
        .configurationDisplayName("Hourly")
        .description("The next hours, with the chance of precipitation.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct LockScreenWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BreezyLock", provider: BreezyProvider()) { entry in
            LockView(entry: entry)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName("Conditions")
        .description("Temperature and conditions for the Lock Screen.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - previews

#Preview("Forecast · small", as: .systemSmall) { ForecastWidget() } timeline: {
    BreezyEntry(date: .now, forecast: .sample)
}
#Preview("Forecast · medium", as: .systemMedium) { ForecastWidget() } timeline: {
    BreezyEntry(date: .now, forecast: .sample)
}
#Preview("Forecast · large", as: .systemLarge) { ForecastWidget() } timeline: {
    BreezyEntry(date: .now, forecast: .sample)
}
#Preview("Hourly · medium", as: .systemMedium) { HourlyWidget() } timeline: {
    BreezyEntry(date: .now, forecast: .sample)
}
#Preview("Lock · rectangular", as: .accessoryRectangular) { LockScreenWidget() } timeline: {
    BreezyEntry(date: .now, forecast: .sample)
}
