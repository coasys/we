import AVFoundation
import UIKit

/// Reads one QR code with the camera and hands its text back: AVFoundation's own QR reader, on the
/// device. The counterpart of Android's `ScanActivity`. The text is not interpreted here; the Rust
/// side parses and checks it. A code that does not carry the prefix (a stranger's QR) is passed over
/// with a line saying so.
///
/// `finish` is called once, after the screen has closed.
final class ScanViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let prefix: String
    private let hint = UILabel()
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "device-key-camera")
    private var preview: AVCaptureVideoPreviewLayer?
    private var finish: ((ScanCode.Result) -> Void)?

    init(prefix: String, title: String?, finish: @escaping (ScanCode.Result) -> Void) {
        self.prefix = prefix
        self.finish = finish
        super.init(nibName: nil, bundle: nil)
        hint.text = title ?? "Point the camera at the QR code"
        modalPresentationStyle = .fullScreen
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not made from a storyboard")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        hint.textColor = .white
        hint.textAlignment = .center
        hint.numberOfLines = 0
        hint.font = .preferredFont(forTextStyle: .body)
        hint.backgroundColor = UIColor.black.withAlphaComponent(0.6)

        var style = UIButton.Configuration.filled()
        style.title = "Cancel"
        let cancel = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in
            self?.end(.cancelled)
        })

        let bar = UIStackView(arrangedSubviews: [hint, cancel])
        bar.axis = .vertical
        bar.alignment = .center
        bar.spacing = 16
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -32),
            hint.widthAnchor.constraint(equalTo: bar.widthAnchor),
        ])
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            start()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted { self?.start() } else { self?.end(.denied) }
                }
            }
        default:
            end(.denied)
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // Closed by something other than this screen.
        if isBeingDismissed { report(.cancelled) }
    }

    private func start() {
        guard preview == nil else { return }
        let output = AVCaptureMetadataOutput()
        guard let camera = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: camera),
              session.canAddInput(input), session.canAddOutput(output)
        else {
            end(.noCamera)
            return
        }
        session.addInput(input)
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        guard output.availableMetadataObjectTypes.contains(.qr) else {
            end(.noCamera)
            return
        }
        output.metadataObjectTypes = [.qr]
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.insertSublayer(layer, at: 0)
        preview = layer
        sessionQueue.async { [session] in session.startRunning() }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        let texts = metadataObjects.compactMap {
            ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let match = texts.first(where: { ScanCode.carries($0, prefix: prefix) }) {
            end(.text(match))
        } else if !texts.isEmpty {
            hint.text = "Wrong QR code. Scan the one on your other device."
        }
    }

    /// Closes the screen, then answers.
    private func end(_ result: ScanCode.Result) {
        guard let finish else { return }
        self.finish = nil
        sessionQueue.async { [session] in session.stopRunning() }
        if presentingViewController != nil {
            dismiss(animated: true) { finish(result) }
        } else {
            finish(result)
        }
    }

    private func report(_ result: ScanCode.Result) {
        guard let finish else { return }
        self.finish = nil
        sessionQueue.async { [session] in session.stopRunning() }
        finish(result)
    }
}
