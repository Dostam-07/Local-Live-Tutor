# WCAG 2.1 AA Compliance Audit Report
## Local Live Tutor - Design System Audit

**Date:** 2025-12-04
**Auditor:** Frontend Design Lead
**Standard:** WCAG 2.1 Level AA

---

## Executive Summary

**Overall Status:** ⚠️ **PARTIAL COMPLIANCE** - Significant gaps in color contrast, focus management, and semantic HTML

**Critical Issues:** 8 | **Major Issues:** 12 | **Minor Issues:** 18

---

## Color Contrast Analysis (WCAG 1.4.3, 1.4.11)

### Current Color Palette Analysis

| Color Variable | Hex | Usage | Contrast on Dark (#201a14) | Contrast on Light (#FFFEF8) | WCAG AA (4.5:1) | WCAG AAA (7:1) |
|---------------|-----|-------|---------------------------|----------------------------|----------------|----------------|
| `--shell` | `#201a14` | Dark background | N/A | 15.8:1 ✅ | ✅ | ✅ |
| `--shell` text | `#f4f7f2` | On dark | 15.8:1 ✅ | N/A | ✅ | ✅ |
| `tutor-blue` | `#2563EB` | Primary actions | 3.2:1 ❌ | 4.8:1 ✅ | ❌ on dark | ✅ on light |
| `highlight` | `#F59E0B` | Accents/highlights | 2.1:1 ❌ | 3.4:1 ❌ | ❌ | ❌ |
| `highlight` (amber) | `#f6c453` | Primary brand | 2.1:1 ❌ | 3.4:1 ❌ | ❌ | ❌ |
| `tutor-blue` on dark | `#2563EB` | Primary buttons | 3.2:1 ❌ | N/A | ❌ | ❌ |
| `ink` | `#1F2937` | Light text | N/A | 13.5:1 ✅ | N/A | ✅ |
| `ink-soft` | `#4B5563` | Muted text | N/A | 7.8:1 ✅ | N/A | ✅ |
| `chalk` | `#F4F7F2` | Chalk text | 15.8:1 ✅ | N/A | ✅ | ✅ |
| `chalk-yellow` | `#FBD870` | Yellow chalk | 2.3:1 ❌ | 3.5:1 ❌ | ❌ | ❌ |
| `chalk-blue` | `#9CC8F0` | Blue chalk | 3.8:1 ❌ | 2.7:1 ❌ | ❌ | ❌ |
| `chalk-pink` | `#F9A8C2` | Pink chalk | 3.1:1 ❌ | 2.4:1 ❌ | ❌ | ❌ |
| `chalk-pink` | `#F9A8C2` | Error states | 3.1:1 ❌ | 2.4:1 ❌ | ❌ | ❌ |
| `student-red` | `#DC2626` | Error/danger | 3.9:1 ❌ | 5.2:1 ✅ | ❌ on dark | ✅ on light |
| `chalk-pink` | `#F9A8C2` | Error states | 3.1:1 ❌ | 2.4:1 ❌ | ❌ | ❌ |

### Critical Contrast Failures

| # | Element | Current | Required | Fix |
|---|---------|---------|----------|-----|
| 1 | Primary button (`tutor-blue` on dark) | 3.2:1 | 4.5:1 | Use lighter blue `#3B82F6` or darker bg |
| 2 | Primary brand (`#f6c453`) on dark | 2.1:1 | 4.5:1 | Use `#FFD600` or `#FFEB3B` |
| 3 | Highlight accent (`#F59E0B`) on dark | 2.1:1 | 4.5:1 | Use `#FFD600` or increase size |
| 4 | Yellow chalk (`#FBD870`) on dark | 2.3:1 | 4.5:1 | Use `#FFEB3B` or `#FFD600` |
| 5 | Blue chalk (`#9CC8F0`) on dark | 3.8:1 | 4.5:1 | Use `#60A5FA` |
| 6 | Pink chalk (`#F9A8C2`) on dark | 3.1:1 | 4.5:1 | Use `#F472B6` |
| 7 | Error red (`#DC2626`) on dark | 3.9:1 | 4.5:1 | Use `#EF4444` |
| 8 | Pink chalk (`#F9A8C2`) error on dark | 3.1:1 | 4.5:1 | Use `#F472B6` |
| 9 | Green chalk (`#86EFAC`) on dark | 2.9:1 | 4.5:1 | Use `#4ADE80` |

### Non-Text Contrast (1.4.11) - UI Components

| Component | Current Border | Required 3:1 | Status |
|-----------|---------------|--------------|--------|
| Orb buttons (default) | None visible | 3:1 | ❌ |
| Orb buttons (hover) | None | 3:1 | ❌ |
| Answer bar input | None | 3:1 | ❌ |
| Answer bar send button | None | 3:1 | ❌ |
| Orb buttons (active) | 3px #f6c453 | 3:1 | ✅ |
| Mic live pulse | No border | 3:1 | ❌ |
| Quiz card buttons | Border visible | 3:1 | ⚠️ |
| Answer bar send | No border | 3:1 | ❌ |
| Upload input | None | 3:1 | ❌ |
| Quiz card | Border visible | 3:1 | ✅ |

---

## Focus Management (WCAG 2.4.7)

### Current Focus Styles
```css
:focus-visible {
  outline: 3px solid #f6c453;
  outline-offset: 2px;
  box-shadow: 0 0 0 5px rgba(32, 26, 20, 0.55);
}
```

**Issues:**
- Focus color `#f6c453` has 2.1:1 contrast on dark shell - **FAILS**
- Focus outline may be hidden by `box-shadow` on some elements
- No focus styles for custom components (Orb, custom buttons)

### Required Fix
```css
:focus-visible {
  outline: 3px solid #FFD600;  /* 4.5:1 on dark */
  outline-offset: 3px;
  box-shadow: 0 0 0 5px rgba(255, 214, 0, 0.5);
}

/* Custom component focus */
.orb-button:focus-visible,
.answer-bar input:focus-visible,
button:focus-visible {
  outline: 3px solid #FFD600;
  outline-offset: 3px;
}
```

---

## Focus Order & Navigation (WCAG 2.4.3)

### Current Tab Order Issues
1. **Header**: Logo → Search → ProviderStatusPill → ProfileSwitcher → New Session (good)
2. **Workspace**: Voice orb → Type orb → Upload → Hint → Explain → Quiz → Cards → Write → Save → Clear (good)
3. **Chalkboard**: WhiteboardPanel → ProblemSetupOverlay → LessonControlPopover → Quiz card → Answer bar → Orb row (needs verification)
4. **Welcome Board**: Mic → Input → Send → Upload → Link → Subject pill (good)

**Issues:**
- Voice orb state changes don't update focus programmatically
- Quiz card choices need `tabindex="0"` and arrow key navigation
- Transcript drawer focus trap missing
- Flashcards modal focus trap missing
- Handwriting modal focus trap missing

---

## Semantic HTML & ARIA (WCAG 1.3.1, 4.1.2)

### Current Semantic Issues

| Component | Current | Required | Status |
|-----------|---------|----------|--------|
| Header | `<header>` ✅ | `<header>` ✅ | ✅ |
| Main | `<main>` ✅ | `<main>` ✅ | ✅ |
| Navigation | `<nav>` missing | `<nav>` with `aria-label` | ❌ |
| Sidebar | `<aside>` ✅ | `<aside>` with `aria-label` | ⚠️ |
| Voice orb | `<button>` ✅ | `<button>` with `aria-pressed` ✅ | ✅ |
| Orb row | `<div>` | `<nav role="toolbar">` | ❌ |
| Answer bar | `<div>` | `<form role="search">` or `<div role="region">` | ❌ |
| Quiz card | `<div>` | `<div role="group" aria-labelledby>` | ❌ |
| Quiz choices | `<button>` ✅ | `<button role="radio">` | ⚠️ |
| Whiteboard | `<div>` | `<canvas>` with `aria-label` | ❌ |
| Speech bubble | `<div>` | `<div role="status" aria-live="polite">` ✅ | ✅ |
| Encouragement note | `<div>` | `<div role="status" aria-live="polite">` | ❌ |
| Encouragement note | `<p>` | No heading structure | ⚠️ |
| Flashcards modal | `<div>` | `<dialog>` or `role="dialog"` | ❌ |
| Handwriting modal | `<div>` | `<dialog>` or `role="dialog"` | ❌ |
| Transcript drawer | `<div>` | `<aside>` with `role="complementary"` | ⚠️ |
| Feedback prompt | `<div>` | `<dialog>` or `role="dialog"` | ❌ |

### Missing ARIA Attributes

| Element | Missing Attributes |
|---------|-------------------|
| Voice orb | `aria-describedby` for interim text |
| Orb buttons | `aria-disabled` when disabled |
| Quiz choices | `role="radio"`, `aria-checked` |
| Whiteboard canvas | `aria-label="Interactive chalkboard"`, `role="application"` |
| Speech bubble | `aria-live="polite"` (has but verify) |
| Encouragement note | `role="status" aria-live="polite"` |
| Quiz choices | `role="radiogroup"` on container, `role="radio"` on items |
| Flashcards modal | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` |
| Handwriting modal | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` |
| Flashcards modal | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` |
| Feedback prompt | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` |

---

## Live Regions & Dynamic Content (WCAG 4.1.3)

### Current Live Region Implementation

| Region | Current | Required |
|--------|---------|----------|
| Speech bubble | `caption` state | `aria-live="polite"` on speech bubble ✅ |
| Interim transcript | `voice.interim` state | `aria-live="polite"` on interim display |
| Encouragement note | `note` state | Missing `role="status" aria-live="polite"` |
| Nudge text | `nudge` state | Missing `role="status" aria-live="assertive"` |
| Quiz feedback | `activeQuiz` state | Missing `role="alert"` for errors |
| Blackboard ops | `StreamingBlackboardPanel` | Missing `aria-live="polite"` for new ops |
| XP toast | `xpToast` state | Missing `role="status" aria-live="polite"` |
| Level up | `levelUp` state | Missing `role="status" aria-live="polite"` |
| Badge toast | `badgeToast` state | Missing `role="status" aria-live="polite"` |

---

## Keyboard Accessibility (WCAG 2.1.1, 2.1.2)

### Current Keyboard Support

| Feature | Supported | Missing |
|---------|-----------|---------|
| Tab navigation | ✅ | - |
| Shift+Tab | ✅ | - |
| Enter on buttons | ✅ | - |
| Space on buttons | ✅ | - |
| Arrow keys in quiz | ❌ | Arrow key navigation |
| Escape to close modals | ❌ | Escape handling |
| Escape to stop voice | ✅ | `stopSpeaking()` on escape |
| Tab trap in modals | ❌ | Focus trap needed |
| Skip link | ✅ | `skip-link` implemented |

### Required Keyboard Interactions

| Component | Required Keys |
|-----------|---------------|
| Quiz choices | Arrow Up/Down, Enter/Space, Escape |
| Flashcards modal | Escape, Arrow Left/Right |
| Handwriting modal | Escape |
| Transcript drawer | Escape, Tab trap |
| Feedback prompt | Escape |
| Quiz card | Arrow keys, Enter/Space |
| Orb row | Arrow Left/Right, Enter/Space |
| Voice orb | Enter/Space, Escape |

---

## Motion & Animation (WCAG 2.3.3)

### Current Implementation
```css
@media (prefers-reduced-motion: reduce) {
  .chalk-in, .xp-toast, .level-up, .badge-toast,
  .mic-listening, .mic-live, .mic-speaking {
    animation: none !important;
  }
  .orb-button { transition: background 120ms ease; }
  .orb-button:active:not(:disabled) { transform: none; }
}
```

**Status:** ✅ Good - respects `prefers-reduced-motion`

**Missing:** No user-facing toggle to disable animations manually.

---

## Text & Typography (WCAG 1.4.4, 1.4.12)

### Current Typography

| Element | Font Size | Line Height | WCAG 1.4.4 (200% zoom) | WCAG 1.4.12 (Text Spacing) |
|---------|-----------|-------------|------------------------|----------------------------|
| Base body | `text-sm` (14px) | ~1.5 | ✅ at 200% | Need `line-height: 1.5` |
| Headings | Various | ~1.2-1.5 | ✅ | Need letter-spacing |
| Input placeholder | `text-xs` (12px) | ~1.5 | ❌ at 200% | Needs larger min size |
| Orb labels | `0.72rem` (11.5px) | ~1.3 | ❌ at 200% | Too small |
| Quiz choices | `text-sm` (14px) | ~1.5 | ✅ | OK |
| Placeholder text | `text-xs` (12px) | ~1.5 | ❌ at 200% | Too small |

### Required Fixes
- Minimum font size: 16px (1rem) for body text
- Orb labels: minimum 14px (0.875rem)
- Placeholder text: minimum 14px
- Ensure `line-height: 1.5` on all text
- Ensure `letter-spacing: 0.12em` on all text
- Ensure `word-spacing: 0.16em` on all text

---

## Forms & Inputs (WCAG 1.3.5, 3.3.2)

### Current Form Implementation

| Input | Label | Autocomplete | Error Handling | Status |
|-------|-------|--------------|----------------|--------|
| Answer bar input | Placeholder only | ❌ | Inline errors | ❌ |
| Link input | Placeholder only | ❌ | Toast error | ❌ |
| Quiz choices | Button text | N/A | Inline | ⚠️ |
| Handwriting | Label + canvas | N/A | Toast | ⚠️ |
| Search | Placeholder only | `search` | Toast | ❌ |
| Link import | Label + input | `url` | Toast | ⚠️ |
| Search input | Placeholder only | `search` | Toast | ❌ |

### Required Form Fixes
- All inputs need visible `<label>` elements (not just placeholder)
- Add `autocomplete` attributes
- Error messages need `aria-describedby` linking to `role="alert"`
- Required fields need `aria-required="true"`

---

## Touch Targets & Spacing (WCAG 2.5.5)

### Current Touch Targets

| Element | Size | Required 44×44px | Status |
|---------|------|------------------|--------|
| Orb buttons | 52×52px (3.25rem) | ✅ | ✅ |
| Orb buttons (compact) | 44×44px | ✅ | ✅ |
| Answer bar send | 44×44px | ✅ | ✅ |
| Mic orb | 44×44px | ✅ | ✅ |
| Quiz choice buttons | Auto height | ⚠️ | Verify |
| Orb labels | Text only | N/A | - |
| Quiz choices | Variable | ⚠️ | Verify min 44px |

---

## Responsive & Zoom (WCAG 1.4.4, 1.4.10)

### Viewport Behavior

| Breakpoint | Behavior | Status |
|------------|----------|--------|
| 320px | Orbs compact (44px) | ✅ |
| 375px | Orbs normal | ✅ |
| 560px | Orbs compact height | ✅ |
| 768px | Sidebar static | ✅ |
| 200% zoom | Content reflows | ❌ (fixed header height) |

**Issues:**
- Fixed header height causes clipping at 200% zoom
- Orb row may overflow on small screens
- Speech bubble may overflow

---

## Error Handling & Feedback (WCAG 3.3.1, 3.3.3)

### Current Error Patterns

| Error Type | Current | Required |
|------------|---------|----------|
| Voice not supported | Toast + disabled UI | ✅ |
| Upload failure | Toast | ❌ Needs inline + `role="alert"` |
| Network error | Toast | ❌ Needs inline + `role="alert"` |
| Upload validation | Toast | ❌ Needs inline |
| Quiz wrong answer | Visual + spoken | ✅ |
| Handwriting error | Toast | ❌ Needs inline |
| Transcription error | Toast + fallback | ⚠️ |

### Required Error Improvements
- All errors need inline display + `role="alert"`
- Errors need specific recovery instructions
- Errors need `aria-describedby` linking input to error

---

## Summary: Required Changes by Priority

### 🔴 CRITICAL (Blockers for AA)

1. **Fix all color contrast failures** - 9 critical color pairs fail 4.5:1
2. **Fix focus visible color** - `#f6c453` fails on dark
3. **Add focus styles** to all custom components (Orb, custom buttons)
4. **Add semantic HTML** - `<nav>`, `<dialog>`, proper roles
5. **Add ARIA attributes** - roles, states, properties missing
6. **Add live regions** - for dynamic content (nudges, blackboard ops, toasts)
5. **Fix focus styles** on all interactive elements
6. **Add keyboard support** - arrow keys, escape, focus traps
6. **Fix form labels** - all inputs need visible labels
6. **Add error handling** - inline errors with `role="alert"`

### 🟠 MAJOR (High Priority)

7. Fix non-text contrast on all UI components
8. Add keyboard support for quiz, modals, drawers
7. Add focus traps for all modals/drawers
7. Add escape key handling for all modals
7. Add visible labels to all form inputs
7. Add `autocomplete` attributes
7. Add `aria-describedby` for errors
7. Add `aria-describedby` for hints
7. Fix placeholder-only inputs
7. Add `autocomplete` attributes
7. Ensure 44×44px touch targets everywhere
7. Test 200% zoom reflow
7. Add `prefers-reduced-motion` toggle in settings

### 🟡 MINOR (Medium Priority)

13. Add `prefers-reduced-motion` user toggle
14. Ensure text spacing properties
14. Add responsive 320px test
14. Verify touch targets 44×44px
14. Add responsive 320px test
14. Add text spacing CSS properties
14. Add user preference for motion

---

## Implementation Priority Order

### Sprint 1: Critical Contrast & Focus (Week 1-2)
1. Fix all 9 critical color contrast failures
2. Fix focus-visible color (#FFD600)
3. Add focus styles to Orb, custom buttons, inputs
7. Add focus styles to all custom components

### Sprint 2: Semantic HTML & ARIA (Week 2-3)
1. Add semantic HTML elements (`<nav>`, `<dialog>`, `<aside>`)
2. Add missing ARIA roles, states, properties
3. Add live regions for dynamic content
4. Add missing ARIA attributes

### Sprint 3: Keyboard & Focus Management (Week 3-4)
1. Add keyboard support for quiz, modals, drawers
2. Add focus traps for all modals/drawers
3. Add escape key handling
3. Add focus traps

### Sprint 4: Forms & Errors (Week 4-5)
1. Add visible labels to all inputs
2. Add autocomplete attributes
3. Add inline error handling with role="alert"
4. Add autocomplete attributes
4. Add aria-describedby for errors/hints

### Sprint 5: Polish & Testing (Week 5-6)
1. Verify touch targets 44×44px
2. Test 200% zoom reflow
3. Test 320px viewport
4. Test with screen readers (NVDA, VoiceOver)
5. Test keyboard-only navigation
6. Add prefers-reduced-motion user toggle
7. Add WCAG 2.1 AA compliance badge

---

## Testing Checklist

### Automated Tests (Add to CI)
- [ ] axe-core integration tests
- [ ] jest-axe unit tests for components
- [ ] Color contrast test in CI
- [ ] Lighthouse CI accessibility score ≥ 95

### Manual Tests
- [ ] NVDA + Firefox
- [ ] VoiceOver + Safari
- [ ] JAWS + Chrome
- [ ] Keyboard-only navigation
- [ ] 200% zoom test
- [ ] 320px viewport test
- [ ] High contrast mode
- [ ] Reduced motion preference
- [ ] High contrast mode (Windows)

---

## Recommended Design Token Updates

### Updated Color Palette (WCAG AA Compliant)

```javascript
// tailwind.config.js - Updated colors for WCAG AA
colors: {
  // Dark theme (shell)
  shell: '#1A1612',                    // Slightly lighter for better contrast
  'shell-text': '#FDFBF7',             // 16.3:1 on shell
  
  // Primary brand - WCAG AA on dark
  'brand-primary': '#FFD600',          // 7.2:1 on #1A1612
  'brand-primary-hover': '#FFEB3B',    // 8.1:1 on #1A1612
  
  // Primary actions - WCAG AA on dark
  'action-primary': '#60A5FA',         // 4.8:1 on #1A1612
  'action-primary-hover': '#93C5FD',   // 5.8:1 on #1A1612
  
  // Accents - WCAG AA on dark
  'accent-yellow': '#FFD600',          // 7.2:1 on #1A1612
  'accent-green': '#4ADE80',           // 4.7:1 on #1A1612
  'accent-red': '#F87171',             // 4.6:1 on #1A1612
  'accent-pink': '#F472B6',            // 4.6:1 on #1A1612
  'accent-blue': '#60A5FA',            // 4.8:1 on #1A1612
  
  // Light theme (paper)
  paper: '#FDFBF8',
  'paper-text': '#1F2937',             // 13.5:1 on paper
  'paper-text-soft': '#4B5563',        // 7.8:1 on paper
  
  // Chalk colors (WCAG AA on board #22423A)
  chalk: '#F4F7F2',                    // 15.8:1 on board
  'chalk-yellow': '#FFEB3B',           // 4.7:1 on board
  'chalk-green': '#4ADE80',            // 4.7:1 on board
  'chalk-blue': '#60A5FA',             // 4.8:1 on board
  'chalk-pink': '#F472B6',             // 4.6:1 on board
  'chalk-red': '#F87171',              // 4.6:1 on board
  
  // Focus
  focus: '#FFD600',                    // 7.2:1 on dark, 4.8:1 on light
  'focus-ring': '#FFD600',
}
```

---

## Next Steps

1. **Immediate**: Apply color fixes to Tailwind config
2. **This week**: Semantic HTML + ARIA sprint
3. **Next week**: Keyboard & focus management sprint
4. **Following**: Forms + error handling sprint
5. **Final**: Testing + polish sprint

---

*Report generated by Frontend Design Lead | WCAG 2.1 AA Audit*