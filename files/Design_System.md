# Visual Design System

## Simplified Home controls — November 13, 2026

- Keep For me / From me and Month / Day on Home. Remove the horizontal status tabs and the primary List tab.
- Search and one filter button open the same scrollable filter sheet; Search focuses the reminder-search input. Keep status (All statuses / Overdue / Upcoming / Completed), person selection, and reminder/people search inside the sheet, with immediate updates, Reset, and Done.
- Today remains a calendar shortcut. The filter button shows the number of active status/person/search filters.
- One overdue notice opens matching overdue reminders across dates. Status choices also open results across dates. “All reminders” inside the sheet opens the existing grouped list, preserving person/search filters and resetting status. Month / Day returns to calendar browsing.
- These controls supersede the earlier Month / Day / List and date/status tab guidance below. Calendar counts still respect active filters; calendar navigation and filtering do not download data.

---

## Interval reminder dates — November 13, 2026

- Create Reminder offers the existing quick pre-reminders and an optional interval mode for multiple alerts before one due date.
- Use “Remind every … days” with a numeric input and labeled minus/plus controls. Explicitly generate the schedule and show the actual dates and local times before saving.
- Each row shows a relative label such as “10 days before the due date.” Earlier/later controls move a row one local calendar day and stop at its neighboring dates. Disable unavailable adjustments; never reorder or overlap dates silently.
- The final row is the task's due time and stays fixed. Always include it once, including when the interval does not divide the remaining days evenly.
- Regenerating manually adjusted dates requires confirmation. Changes to the task date must invalidate the old generated schedule so it cannot be submitted accidentally.
- Explain invalid intervals, elapsed dates, and the limit of 30 alerts per task inline. Preserve theme tokens and accessible tap targets. These are multiple alerts for a single task, so calendar counts remain one task.

---

## Calendar views — November 13, 2026

- Reminders opens in Month view, with a Month / Day / List selector. Keep For me / From me and the existing status, person, and text filters across views.
- Month shows a local-calendar grid with one reminder count per date, based on each reminder's due timestamp. Multiple notification offsets do not add to that count. Selecting a date opens Day view.
- Provide previous/next date navigation and a Today shortcut. Day lists the selected date's reminders chronologically with visible local times and existing detail/completion actions.
- Counts and day entries use the same filtered reminders. Preserve access to reminders without a valid timestamp through an explicit undated section; never infer a date from display text.
- Follow existing steel-blue tokens, Roboto typography, light/dark themes, and accessible controls. Calendar navigation reads local state; incoming downloads still require the established sync triggers.

---

## Welcome and phone sign-in update — October 18, 2026

The approved `output/previews/animated-login.html` is implemented natively in `WelcomeScreen.tsx`:

- The brand header and “Continue with phone” action remain stationary. Only the central illustration and copy move between three walkthrough slides: sharing, timely reminders, and completion. Phone OTP is the primary login method; Google/Apple buttons are no longer presented.
- Use compact 22px headings, 14px supporting text, and simple animated icons with no task cards or example task details.
- Advance automatically after seven seconds on each slide. Support horizontal swipes and direct slide selection using three small indicators. The active indicator uses a brighter blue track and contrasting progress fill. There is no play button and no hover/focus pause.
- Use the native animation driver. Stop timers and animation when the screen is hidden, the app is backgrounded, or the person is interacting with a swipe or sign-in dialog. Respect reduced-motion settings with static illustrations and immediate slide changes.
- Logged-out startup and logout open Welcome. Restored signed-in sessions go directly to the task list. Existing phone login can return to Welcome.
- Welcome opens phone entry directly. Phone entry, OTP verification, and profile setup share the compact 22px heading style, themed brand header, and rounded controls. Phone and OTP forms scroll when the keyboard is open.
- The code field presents six responsive boxes backed by one native input for full-code paste and OTP autofill. Show the resend countdown as minutes and seconds. Existing users go home after verification; new users continue to profile setup.
- The existing backend OTP service is reused. Live SMS delivery configuration remains a separate backend requirement.

---

## Home screen update — October 17, 2026

The approved home-screen mockup supersedes the original task-list and navigation guidance below:

- Keep the steel-blue palette, off-white background, and white cards with restrained borders. Use 20px horizontal margins, 14px task-card corners, and existing Roboto fonts.
- Show the Reminded bell/check mark, profile avatar, and “Your reminders” heading. Search opens from the heading's search button.
- Use “For me / From me” segments, followed by horizontally scrollable “All / Overdue / Today / Upcoming / Completed” filter tabs.
- Show an “Everyone” person selector and result count beneath the date filters. Tapping it opens a searchable bottom sheet; selecting a person applies immediately. A separate clear button resets the person filter. Date, direction, person, and text filters work together.
- On All, group reminders by urgency and lifecycle, with section counts. On a specific date/status tab, show one list without repeating the heading. Use UTC timestamps rendered in the viewer's local timezone; past active reminders are overdue. Preserve awaiting-confirmation, cancelled, and declined states in All.
- Task cards lead with a 17px title and clearly visible deadline. Person details are secondary, with softly tinted initial avatars. Keep high-priority flags, actual reply counts, and attachment indicators compact. Replace the old note/message previews and delivery ticks on the home screen with this simpler layout.
- Offer a 44px tap target to mark received active reminders done, using the existing completion-request action. Creator tasks open their details for review.
- Keep a labeled “+ New reminder” floating button clear of the bottom navigation, with sufficient scroll padding to reach the final card.
- Use “Reminders / Activity / Profile” bottom tabs. Activity surfaces reminder requests, pending completion confirmations, and finished reminders from existing app state. Its attention dot is static rather than blinking.
- Match light and dark themes. Keep controls and filters scrollable on smaller screens; the person sheet accommodates the keyboard. Do not add decorative bottom waves.

These changes concern presentation and local filtering. They do not implement the outstanding backend syncing, consent enforcement, or authentication work described elsewhere.

---

> Purpose of this document: defines the visual language — color, type, spacing, and component styling — for the React Native client. Pair with `UX_Product_Spec.md`, which defines behavior. A coding agent implementing screens should derive all visual decisions from the tokens below rather than improvising new colors or spacing values per screen.

---

## 1. Design Intent

This is a **utility app used many times a day, often glanced at quickly** (checking a task list, reading a notification, replying to a comment). The design should prioritize fast scanning and clear status communication over decoration. Think "calm productivity tool," not "marketing landing page" — restrained color use, generous whitespace, and status communicated through color/iconography rather than text alone, since the core list screen is scanned, not read.

The one place this app earns a bit of personality is the chat thread inside a task — it's the most human-feeling part of the app (voice notes, photos, back-and-forth comments), so it can feel slightly warmer there than the otherwise utilitarian list/dashboard areas.

---

## 2. Color Tokens

Define these as a single source of truth (e.g. a `theme.js` / `colors.ts` file) — never hardcode hex values in components.

| Token | Hex | Usage |
|---|---|---|
| `color.primary` | `#3A6EA5` | Primary actions, active tab/segment, links |
| `color.primaryDark` | `#274A73` | Pressed states, headers |
| `color.background` | `#F7F8FA` | Screen background |
| `color.surface` | `#FFFFFF` | Cards, list rows, sheets |
| `color.textPrimary` | `#1C1F26` | Titles, primary text |
| `color.textSecondary` | `#6B7280` | Details preview, timestamps, captions |
| `color.border` | `#E3E6EA` | Hairlines, dividers, input borders |
| `color.success` | `#2E9E6B` | Completed status, confirm actions |
| `color.warning` | `#E0A93D` | Pending/overdue status |
| `color.danger` | `#D14B4B` | Cancel, block, destructive actions |
| `color.priorityHigh` | `#D14B4B` | High priority tag |
| `color.priorityMedium` | `#E0A93D` | Medium priority tag |
| `color.priorityLow` | `#3A9E6B` | Low priority tag |
| `color.unread` | `#3A6EA5` | Unread/new indicator dot |

Status and priority should **always** be communicated through one of these tokens, never through default OS colors or inline one-off hex values — this keeps every screen visually consistent without needing a designer to review every PR.

---

## 3. Typography

Use two type roles, not more — this app doesn't need a decorative display face:

- **Primary face:** the platform system font (San Francisco on iOS, Roboto on Android) for everything. Trying to bundle a custom font for a v1 utility app adds load-time and bundle-size cost without much payoff here.
- **Type scale:**

| Token | Size | Weight | Usage |
|---|---|---|---|
| `type.title` | 18px | 600 (semibold) | Task title in list row, screen headers |
| `type.body` | 15px | 400 (regular) | Task details, chat messages |
| `type.caption` | 13px | 400 (regular) | Timestamps, secondary metadata |
| `type.label` | 12px | 600 (semibold), uppercase, letter-spacing 0.5 | Priority tags, status badges |
| `type.button` | 16px | 600 (semibold) | Primary button text |

Keep line-height generous on `type.body` (around 1.4×) since chat threads and task details are read in short bursts, often one-handed.

---

## 4. Spacing & Layout

Use a consistent 4px base unit. Don't introduce arbitrary spacing values (e.g. 13px, 22px) — always a multiple of 4.

| Token | Value | Usage |
|---|---|---|
| `space.xs` | 4px | Icon-to-text gaps |
| `space.sm` | 8px | Internal card padding (compact) |
| `space.md` | 16px | Standard screen margin, card padding |
| `space.lg` | 24px | Section spacing |
| `space.xl` | 32px | Empty-state vertical spacing |

- Screen horizontal margin: `space.md` (16px) on both sides, consistently across all screens.
- List rows: full-width cards on `color.surface`, separated by `space.sm` vertical gap (not hairline dividers) — gives a slightly softer, less dense feel appropriate for a personal task list.
- Border radius: 12px on cards and buttons, 8px on small tags/chips, full-round on avatars. Keep this consistent — don't mix radius values across components.

---

## 5. Key Components

### Task List Row
- `color.surface` card, 12px radius, `space.md` internal padding.
- Avatar (32px circle) top-left.
- Title (`type.title`) truncated to 1 line.
- Details preview (`type.body`, `color.textSecondary`) truncated to 2 lines.
- Date/time + priority tag aligned on the same row, right-aligned or below title depending on available width.
- Read-state tick icon (single/double, `color.textSecondary` / `color.primary`) bottom-right of the card, echoing the WhatsApp pattern referenced in the product spec.

### Priority Tag
- Small pill, `type.label` text, background = priority color at ~15% opacity, text = full-strength priority color. Never rely on color alone — always pair with the text label (High / Medium / Low) for accessibility.

### Status Badge
- Same pill style as priority tags, but using `color.success` / `color.warning` / `color.textSecondary` (for cancelled) — keep these visually distinct enough from priority tags that the two aren't confused (e.g. priority tags top-right of the card, status badge inline with the title).

### Chat Bubble (Task Detail)
- Sender's own messages: right-aligned, `color.primary` at low opacity background, `color.textPrimary` text.
- Other party's messages: left-aligned, `color.surface` background, subtle `color.border` outline.
- System messages (edits, cancellations, completions): centered, `type.caption`, `color.textSecondary`, no bubble background — should read clearly as "not a message from a person."
- Voice note bubble: play/pause icon button + duration label + optional waveform, same bubble shell as text.
- Image bubble: rounded image thumbnail (max height ~200px, preserve aspect ratio), tap to open full-screen pinch-zoom viewer.

### Buttons
- Primary: solid `color.primary` background, white text, 12px radius, full-width on forms (e.g. "Create Task"), inline-width elsewhere.
- Destructive: solid `color.danger` background, white text — reserved for Cancel/Block/Delete only, never used for routine actions, so its color always signals "this undoes something."
- Secondary/ghost: `color.border` outline, `color.textPrimary` text, transparent background — used for "Decline," "Reopen," etc.

### Banners (Notification permission, Pending requests)
- Full-width, `space.md` padding, soft background tint of the relevant token (`color.warning` at low opacity for permission nudges, `color.primary` at low opacity for pending requests), dismissible with a small close icon unless the underlying issue is unresolved (e.g. don't let the user permanently dismiss the notification-permission banner if notifications are still off — re-show it on next relevant app open).

### Empty States
- Centered icon + short message + single action button where relevant (e.g. empty "Created by me" tab: icon, "No tasks yet," "Create a task" button). Treat empty states as an invitation to act, not just a placeholder message.

---

## 6. Iconography

Use a single consistent icon set across the app (e.g. Feather, Phosphor, or similar outline-style set) — never mix icon families. Outline style (not filled) fits the calm/utility tone better than heavier filled icons; reserve filled icons only for active/selected states (e.g. an active tab icon can switch to filled to show selection).

---

## 7. Motion

Keep animation minimal and functional, not decorative:

- Screen transitions: standard platform-native push/pop (don't override with custom transitions).
- New chat message appearing: a quick fade/slide-in (150–200ms), not a bounce or elaborate entrance.
- Status changes (e.g. marking done): a brief checkmark animation is fine as the one moment of "delight" in the app, but keep it short and skip-able — this app is used too often, too quickly, for animation to get in the way of speed.
- Respect OS-level "reduce motion" accessibility settings — disable non-essential transitions when that setting is on.

---

## 8. Accessibility Notes

- Never use color as the only signal for status or priority — always pair with text or icon.
- Maintain minimum 4.5:1 contrast ratio for body text against its background (verify `color.textSecondary` on `color.background` specifically, as gray-on-light-gray combinations are the easiest contrast mistake to make).
- Tap targets minimum 44×44pt, especially on list row actions and chat bubble controls (play/pause, image tap).
- Support dynamic font scaling (respect the OS text-size setting) rather than hardcoding pixel sizes that ignore accessibility scaling preferences.
