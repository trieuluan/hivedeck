# ADR-054: Decoupled PendingApprovalTray & Self-Contained AskUserQuestionBanner

**Status**: Accepted  
**Date**: 2026-12-09  
**Relates to**: ADR-053 (Live Mid-Turn Steering & Multi-Message FIFO Queue)

## Context

Sau khi triển khai **Queue-First Unlocked Composer & Click-in-Queue Live Mid-Turn Steering** (ADR-053), người dùng có thể soạn và xếp hàng tin nhắn liên tục trong lúc Captain hoặc Crew đang chạy. Tuy nhiên, mỗi khi agent phát sinh yêu cầu duyệt (`pendingApproval` — chạy `Bash`, `Edit`, MCP tool, `ExitPlanMode`, git `merge_issue`/`push_issue`/`create_release_tag` hoặc `AskUserQuestion`), giao diện cũ vẫn chiếm dụng trực tiếp ô chat dưới cùng (`SessionChatBox`):

1. `SessionChatBoxContainer` tráo `scratchId` từ `sessionId` sang `pendingApproval.approvalId`, làm trắng bản nháp người dùng đang gõ dở.
2. `SessionChatBox` đổi nghĩa phím gửi (`Enter`/`⌘+Enter`) và ẩn nút `Queue`, khiến người dùng bấm Enter để xếp hàng đúng lúc bật popup duyệt tool sẽ vô tình gửi `denyAsync` (Từ chối tool) với lý do chính là tin định xếp hàng.
3. Các tool thường (`Bash`, `Edit`, MCP) không có thẻ tóm tắt lệnh/file ngay tại khay trên khung chat, và `ApprovalFeedbackContext` (`enterFeedbackMode`) trở thành dead code không còn caller.

## Decision

1. **Giữ vai trò `SessionChatBox` composer bất biến 100% thời gian:**
   - Ô soạn thảo chính chỉ làm một việc: gửi tin mới (khi `idle`) hoặc xếp vào hàng đợi FIFO (khi `running`), và `editMode` khi người dùng chủ động sửa tin đã gửi.
   - `scratchId` luôn neo cố định theo `isNewSessionMode ? workspaceId : sessionId`, không bao giờ đổi theo `approvalId`.
   - `areAttachmentInputsDisabled` không khoá bởi trạng thái duyệt (`isApproving`/`isDenying`/`isAnswering`).

2. **Tách toàn bộ yêu cầu duyệt tool / plan / git ra `PendingApprovalTray`:**
   - Trích xuất ngữ cảnh phong phú từ `ApprovalInfo` + `entries` qua pure helper `extractPendingApprovalContext` (`toolTitle`, `toolSubject`, `entryPatchKey`, `isPlanApproval`, `gitAction`).
   - `PendingApprovalTray` hiển thị ngay trên composer (bên dưới `QueuedMessagesTray`) với nút `[↗ Timeline]`, `[✓ Duyệt]`, `[✓ Duyệt cả phiên]`, `[Workbench →]` (với Plan), `[Xem diff]` (với Git), và `[✕ Từ chối / Lái lại…]`.
   - Khi cần từ chối kèm lý do / lái lại bước vừa xin quyền (hoặc góp ý sửa plan từ `hivekanban:insert-chat-markdown`), `PendingApprovalTray` tự mở một ô nhập gọn ngay bên trong chính khay đó thay vì mượn composer chính.

3. **Tự chủ hoá `AskUserQuestionBanner`:**
   - Bổ sung chip `[✎ Khác…]` mở ô input câu trả lời tự do ngay bên trong `AskUserQuestionBanner`, bỏ `forwardRef` / `AskUserQuestionBannerHandle` khỏi `SessionChatBox`.

4. **Dọn dẹp `ApprovalFeedbackContext`:**
   - Xoá `ApprovalFeedbackContext.tsx` và các `<ApprovalFeedbackProvider>` không còn sử dụng.

## Consequences

- Người dùng có thể vừa xem xét lệnh cần duyệt hoặc góp ý sửa plan, vừa tiếp tục gõ và đưa tin nhắn vào `QueuedMessagesTray` mà không bao giờ bị mất nháp hay từ chối nhầm tool.
- Phím tắt `Enter` / `Esc` bên trong `PendingApprovalTray` và `AskUserQuestionBanner` được cô lập (`stopPropagation`) với phím gửi của composer chính.
