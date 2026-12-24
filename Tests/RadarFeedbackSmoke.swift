import Foundation

@main struct RadarFeedbackSmoke {
    @MainActor static func main() {
        for notice in RadarNotice.allCases {
            precondition(!notice.copy.title.isEmpty && !notice.copy.message.isEmpty)
        }
        let feedback = RadarFeedback()
        feedback.show(.topicDone)
        let first = feedback.current!
        feedback.show(.topicDone)
        precondition(feedback.current?.id == first.id)
        feedback.show(.topicReopened)
        feedback.dismiss(first)
        precondition(feedback.current?.notice == .topicReopened)

        var confirmations = 0
        feedback.show(.localSaveFailed, action: { confirmations += 1 })
        let alert = feedback.current!
        feedback.show(.syncPending)
        feedback.show(.syncRestored)
        precondition(alert.isAlert && feedback.current?.id == alert.id)
        feedback.dismiss(alert)
        feedback.dismiss(alert)
        precondition(confirmations == 1 && feedback.current?.notice == .syncRestored)

        feedback.show(.catalogFailed)
        feedback.show(.syncPending)
        precondition(feedback.current?.notice == .catalogFailed)
        feedback.dismissIfVisible(.catalogFailed)
        precondition(feedback.current?.notice == .syncPending)

        feedback.show(.resetSent, alternate: { confirmations += 10 }, action: { confirmations += 1 })
        feedback.dismiss(feedback.current!, alternate: true)
        precondition(confirmations == 11 && feedback.current == nil)
        feedback.show(.localSaveFailed, action: { confirmations += 1 })
        let stale = feedback.current!
        feedback.show(.syncAuth)
        feedback.clear()
        feedback.dismiss(stale)
        precondition(confirmations == 11 && feedback.current == nil)
        print("RadarFeedback smoke PASS")
    }
}
