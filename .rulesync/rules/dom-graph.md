---
root: false
targets: ['*']
description: 'The DOM graph: core Widgets own the chart DOM (ownership, destroy, focus, accessibility). Rules and review red flags for widget and DOM code'
globs:
    - 'packages/ag-charts-core/src/widget/**'
    - 'packages/ag-charts-core/src/dom/**'
    - 'packages/ag-charts-community/src/dom/**'
    - 'packages/ag-charts-community/src/components/**'
    - 'packages/ag-charts-enterprise/src/components/**'
    - 'packages/ag-charts-enterprise/src/features/**/*Widget*.ts'
    - 'packages/ag-charts-enterprise/src/features/**/*Toolbar*.ts'
    - 'packages/ag-charts-enterprise/src/features/**/*Menu*.ts'
    - 'packages/ag-charts-enterprise/src/features/**/*Popover*.ts'
    - 'packages/ag-charts-enterprise/src/features/**/*Dialog*.ts'
    - 'packages/ag-charts-enterprise/src/features/**/*Button*.ts'
    - 'packages/ag-charts-enterprise/src/features/axis-interaction/axisInteraction.ts'
    - 'packages/ag-charts-enterprise/src/features/ranges/ranges.ts'
    - 'packages/ag-charts-enterprise/src/features/text-input/**'
    - 'packages/ag-charts-community/src/**/*DOMProxy*.ts'
    - 'packages/ag-charts-enterprise/src/**/*DOMProxy*.ts'
---

# The DOM Graph

The **DOM graph** is the tree of core `Widget`s (`packages/ag-charts-core/src/widget/`) that owns the chart's DOM UI: toolbars, menus, popovers, dialogs, proxy buttons. It is to DOM rendering what the scene graph is to canvas rendering. It is not the browser's DOM tree: ownership is the widget tree (`parent`, `children`), and an element can sit somewhere in the DOM other than under its owner.

This is a living document. It describes a transition, so whoever changes what it describes (Phase 3 lands, widgets gain batching, a known gap closes, a new widget area appears) updates it in the same change.

## Direction

-   Code outside `widget/` talks to Widgets, never to their elements.
-   `DOMManager` owns a single root Widget, `ChartRootWidget`, so the whole chart DOM is one graph. Modules reach it as `ctx.widgets`, whose typed fields are the containers to attach to (`containerWidget`, `chartWidget`, `seriesBoundsWidget`, `seriesWidget`, `overlayWidget`). The root holds the canvas origin and its `destroy()` (run by `DOMManager.destroy()`) destroys every widget still attached. Some modules still attach raw elements with `domManager.addChild()` until they move to `addChild()` on a container widget (Phase 3).
-   Widget DOM writes get scene-graph-style batching. Today setters write immediately, but write on change: `setBounds()`, `setRotation()`, the style setters (`setHidden()`, `setOpacity()`, `setTranslate()`, `setCssOffset()`, `setCSSVariable()`, …), the attribute setters (`setAria*()`, `setAriaRole()`, `setTabIndex()`, `setTitle()`, the `id` setter), `setData()`, `addClass()`, `removeClass()` and `setTextContent()` skip a write whose value is already in place, as does `toggleClass()` with `force`. The style setters and `setRotation()` compare with the element's current inline value (`setStyleIfChanged()`), which needs no layout and stays right whoever wrote last. A value the browser reads back differently (a number with reduced precision) is matched through its remembered serialisation, kept per value rather than per last write. `setBounds()` runs on every render, so it compares numbers with its last write instead; every other writer of `left`, `top`, `width` or `height` on a widget's element must call `invalidateBounds()`, as `setCssOffset()`, `setWidth()`, `clearWidth()` and `ContextMenuContainerWidget` do. Still unconditional: `setWidth()` (it shares `width` with `setBounds()`), `setInnerText()` (reading `innerText` forces a layout) and `setInnerHTML()` (`innerHTML` does not round-trip the string). `DOMElementProxy` (`.rulesync/rules/dom-performance.md`) is the caching and deferred-write layer for elements outside the widget tree.

**Please help steer.** When your change touches code next to a known gap or an escape, and one step toward the direction is small and safe (adding a missing widget event, swapping a raw write for an existing setter, deleting an exemption that is no longer needed), please take it in the same change. If it is not small, do not skip it silently: say in your PR description or hand-off what you saw and why you left it, so the next agent can pick it up. Reviewers, ask the same question of every change: did it leave a nearby escape that was cheap to fix?

## Ownership (Rust-like)

-   **Widgets own their children and their listeners, unless documented otherwise.** `destroy()` (non-overrideable) runs `destructor()` (overrideable), detaches the element, destroys the children and releases `addListener()` listeners. It runs once: later calls do nothing, and `isDestroyed()` reports it. Never reuse a destroyed widget.
-   **Adding a child links it in the widget tree and the DOM.** `adoptChild()` (protected) links a child in the widget tree only, for wrapping elements that are already in place.
-   **One owner.** `addChild()`, `prependChild()` and `addChildAfter()` (protected) move a child that has another parent: they remove it from that parent first. Re-adding a current child moves it (to the end, the start or after the reference), as DOM `appendChild()`/`prepend()` do. `remove()` detaches without destroying and clears `parent`, so a removed widget can be added again.
-   **Lists and menus own everything they create.** `RovingTabContainerWidget.clear()` and `resize()` destroy the rows they remove. `MenuWidget` also owns the submenus and separators it creates, which are not child widgets (the caller places a submenu in the DOM when it expands), and destroys them in `clear()` and `destroy()`.
-   **Borrowing is permitted but discouraged.** `PopoverWidget.showChildren()` is the one exception: it borrows its children, says so in its JSDoc, and lets go with `remove()`, not `destroy()`. Use borrowing as a last resort or for edge cases only.
-   **`destroy()` releases only what the widget knows about.** Window or document listeners, observers and timers are released in the subclass `destructor()`. An expanded widget left undestroyed (e.g. in a test) keeps its global listeners.
-   **Modules own their roots.** Register the root widget's `destroy()`, and `domManager.removeChild()` for any container requested from DOMManager, with the module's `cleanup`.

## Expandables and focus

An expandable widget owns what it expands (submenus, popovers, dialogs) and is responsible for winding and unwinding focus. Conceptually the DOM graph keeps a focus history: each open expandable remembers what opened it. Opening winds focus into the expanded widget; closing it (e.g. Escape) unwinds and returns focus to whatever opened it, much like a browser's Back button. See `MenuWidget` and `CollapseMode` for an example.

## Widgets do the heavy lifting

Put behaviour in a core widget (a method or subclass), not in the feature using it: roles and `aria-*` (`setAriaRole()`, `setAriaExpanded()`, …), roving tab index and arrow keys (e.g. `RovingTabContainerWidget`), hide hooks (e.g. `Popover.onHide()`) rather than collected hide callbacks, widget events via `addListener()` (their `canvasX`/`canvasY` are `NaN` unless the widget or an ancestor has a canvas origin, see `setCanvasOrigin()`), and narrow semantic setters (`setCssOffset()`, `setCSSVariable()`, `toggleClass()`, …) rather than raw `style` or `setAttribute()`.

**Write on change is the widget's job.** A feature calls its widgets' setters with the current values on every update, and the widget skips what has not changed. The feature keeps no copy of what it wrote to decide whether to call a setter: no `last*` fields, no `getTextContent() !== label` checks, no tracking of which item changed, no label cache. If a setter writes unconditionally, add the check to the setter in `widget/`, so every caller gets it and only the widget, which owns its element, holds that state.

A feature comparing before it calls a widget setter is a finding, and so is a review asking it to. So is a feature that skips an update or `refresh()` because its inputs look unchanged: under write on change that call is already cheap, so ask why it is not. The skip hides a setter that writes unconditionally, or leaves the DOM stale. That also covers a skip that saves the work feeding the DOM, such as measuring every label before any setter runs: make that work cheap in the code that owns it, with a cache or memo there, not a guard in the caller that skips the update.

## Rules

1.  **Do not reach through `getElement()`** outside `widget/`. Use or add a Widget method.
2.  **Lint:** `aglint/widget-boundary` reports every `getElement` reference outside `src/widget/**` and tests in core, community and enterprise. An unavoidable escape takes `// eslint-disable-next-line aglint/widget-boundary -- <reason>`, one site each; a missing reason, a block or file-wide disable, or a directive that no longer suppresses anything fails lint.
3.  **`NativeWidget` is a last-resort fallback.** Prefer an existing subclass (`ContainerWidget`, `IconWidget`, `ButtonWidget`, …). Each `new` or `extends` of it needs `// TODO: Phase 3 "Common Widget Ancestor" - <why>` directly before the statement or class: no ticket key, and do not copy the older `AG−18361` form.
4.  **Keep this file's `globs` current.** They attach this rule by path, so widget or DOM code outside them (say, a widget under `src/series/`) never sees it. If you add such code, extend the `globs` in the same change; reviewers, check for it.
5.  **Write on change lives in the widget.** Features call setters unconditionally; any compare-before-write belongs in the setter, in `widget/`. Subclasses write styles through `setStyleIfChanged()`.

## Review red flags

-   A new `aglint/widget-boundary` exemption, especially one whose reason is a missing Widget method.
-   `addEventListener()`/`attachListener()` on a widget's element, or a global listener not released in `destructor()`.
-   Focus moved by hand (`.focus()` on stored elements, `document.activeElement` checks) instead of through the expandable that owns it.
-   A widget with no owner, a new borrower, a destroyed widget kept for reuse, or `destroy()` on a borrowed widget.
-   `role`, `aria-*` or `style` written on a raw element, or a new fallback without the Phase 3 TODO.
-   A feature that compares before calling a widget setter or keeps its own copy of widget state (`last*` fields, read-then-set checks, per-item change tracking, label caches). A review that asks a caller to add one is the same red flag: point it at the setter instead.
-   A nearby escape left in place that was cheap to fix, with no note saying why.

## Known gaps: low-hanging fruit

Not patterns to copy. Each is a candidate for the small step asked for above; remove an entry when it is fixed.

-   `Widget.insertSiblingAfter()` places an element in the DOM without linking it in the widget tree; its last caller is the context menu's submenu placement (`contextMenu.ts`). Do not add callers; use `addChildAfter()`. Phase 3.
