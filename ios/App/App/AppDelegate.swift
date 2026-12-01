import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

// MARK: - Widget bridge
//
// The web app publishes a compact forecast snapshot every time it paints; the
// widget extension reads it from the shared App Group container. Kept in this
// file rather than its own because the Capacitor project's App target is a
// plain Xcode group — a new file would need adding to the project by hand.

import WidgetKit

enum BreezyAppGroup {
    static let id = "group.ca.oldmanalberta.breezy"
    static let forecastKey = "forecast"
}

@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "publish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setChrome", returnType: CAPPluginReturnPromise),
    ]

    /// Paint the native layers behind the web page — the window, the web
    /// view and its scroll view — with the sky's top colour, so nothing the
    /// system draws around the page (the status-bar strip, a rubber-band
    /// overscroll) can show a different colour from the hero.
    @objc func setChrome(_ call: CAPPluginCall) {
        guard let hex = call.getString("color"),
              let v = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) else {
            call.reject("color missing")
            return
        }
        let colour = UIColor(red: CGFloat((v >> 16) & 0xFF) / 255,
                             green: CGFloat((v >> 8) & 0xFF) / 255,
                             blue: CGFloat(v & 0xFF) / 255, alpha: 1)
        // eased over the same time as the page's own sky fade
        let duration = call.getDouble("duration") ?? 0
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { return }
            let apply = {
                vc.view.backgroundColor = colour
                vc.view.window?.backgroundColor = colour
                if let wv = self.bridge?.webView {
                    wv.backgroundColor = colour
                    wv.scrollView.backgroundColor = colour
                }
            }
            if duration > 0 {
                UIView.animate(withDuration: duration, delay: 0, options: [.curveEaseInOut, .allowUserInteraction, .beginFromCurrentState], animations: apply)
            } else {
                apply()
            }
            self.bridge?.webView?.underPageBackgroundColor = colour
            call.resolve()
        }
    }

    @objc func publish(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("json missing")
            return
        }
        guard let defaults = UserDefaults(suiteName: BreezyAppGroup.id) else {
            // App Group not configured on this build; the widget simply stays empty
            call.resolve(["stored": false])
            return
        }
        defaults.set(json, forKey: BreezyAppGroup.forecastKey)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve(["stored": true])
    }
}

/// The storyboard's root view controller. Registers the local plugin once the
/// bridge exists — Capacitor only auto-discovers plugins that ship as packages.
class BreezyViewController: CAPBridgeViewController {
    private var registered = false

    private func registerBreezyPlugins(from stage: String) {
        guard let bridge = bridge else {
            print("Breezy: \(stage) — bridge not ready yet")
            return
        }
        if registered { return }
        registered = true
        bridge.registerPluginInstance(WidgetBridgePlugin())
        bridge.registerPluginInstance(TipJarPlugin())
        print("Breezy: WidgetBridge registered from \(stage)")
    }

    override open func capacitorDidLoad() {
        registerBreezyPlugins(from: "capacitorDidLoad")
    }

    override open func viewDidLoad() {
        super.viewDidLoad()
        registerBreezyPlugins(from: "viewDidLoad")
        pinWebViewEdgeToEdge()
    }

    override open func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        pinWebViewEdgeToEdge()
    }

    /// The page draws its own sky under the status bar (viewport-fit=cover
    /// plus env(safe-area-inset-top) in the CSS), so the web view has to run
    /// to the very top of the screen with no inset of its own. Built against
    /// the iOS 26 SDK, the scroll view started adding the safe area back as a
    /// content inset and drawing an edge effect over it, which pushed the page
    /// down and left a strip of plain background colour above the hero.
    private func pinWebViewEdgeToEdge() {
        guard let wv = webView else { return }
        if wv.frame != view.bounds, wv !== view {
            wv.frame = view.bounds
            wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        }
        let sv = wv.scrollView
        sv.contentInsetAdjustmentBehavior = .never
        if sv.contentInset != .zero { sv.contentInset = .zero }
        sv.automaticallyAdjustsScrollIndicatorInsets = false
        if #available(iOS 26.0, *) {
            sv.topEdgeEffect.isHidden = true
            sv.bottomEdgeEffect.isHidden = true
        }
        wv.isOpaque = false
    }
}

// MARK: - Tip jar
//
// "Support the developer" in Settings. Tips are consumable in-app purchases,
// which is the only way App Review allows an app to take tips (guideline
// 3.1.1). The product IDs must match TIP_IDS in js/support.js and the
// consumables set up in App Store Connect (or Tips.storekit for local tests).

import StoreKit

@objc(TipJarPlugin)
public class TipJarPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TipJarPlugin"
    public let jsName = "TipJar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
    ]

    private var updates: Task<Void, Never>?

    override public func load() {
        // A purchase interrupted earlier (app closed, Ask to Buy approved
        // later) arrives here; finishing it tells the App Store it was handled.
        updates = Task.detached {
            for await result in Transaction.updates {
                if case .verified(let transaction) = result {
                    await transaction.finish()
                }
            }
        }
    }

    deinit { updates?.cancel() }

    @objc func products(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        Task {
            do {
                let found = try await Product.products(for: ids)
                call.resolve(["products": found.map {
                    ["id": $0.id, "title": $0.displayName, "price": $0.displayPrice]
                }])
            } catch {
                call.reject("Could not load tips: \(error.localizedDescription)")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("id missing")
            return
        }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("Tip not found")
                    return
                }
                switch try await product.purchase() {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        call.reject("Purchase could not be verified")
                        return
                    }
                    await transaction.finish()
                    call.resolve(["status": "success"])
                case .pending:
                    call.resolve(["status": "pending"])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                @unknown default:
                    call.resolve(["status": "cancelled"])
                }
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }
}
