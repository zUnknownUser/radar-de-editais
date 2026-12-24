import Foundation
import Combine

@MainActor final class RadarFeedback: ObservableObject {
    struct Item: Identifiable {
        let id = UUID()
        let notice: RadarNotice
        let alternate: (() -> Void)?
        let action: (() -> Void)?
        var isAlert: Bool { notice.copy.button != nil }
    }

    @Published private(set) var current: Item?
    private var next: Item?

    func show(_ notice: RadarNotice, alternate: (() -> Void)? = nil, action: (() -> Void)? = nil) {
        let item = Item(notice: notice, alternate: alternate, action: action)
        if let visible = current {
            // Do not take focus away from a decision or let a status update hide a failure.
            if visible.notice == notice { return }
            if visible.isAlert {
                if item.isAlert || next?.isAlert != true { next = item }
                return
            }
            if !item.isAlert && visible.notice.copy.tone == .error && notice.copy.tone != .error {
                next = item
                return
            }
        }
        // Frequent edits replace one another rather than leaving a backlog.
        next = nil
        current = item
    }

    func dismiss(_ item: Item, alternate: Bool = false) {
        guard current?.id == item.id else { return }
        current = next
        next = nil
        if alternate { item.alternate?() } else { item.action?() }
    }

    func dismissIfVisible(_ notice: RadarNotice) {
        if next?.notice == notice { next = nil }
        if let item = current, !item.isAlert, item.notice == notice { dismiss(item) }
    }

    func clear() {
        next = nil
        current = nil
    }
}
