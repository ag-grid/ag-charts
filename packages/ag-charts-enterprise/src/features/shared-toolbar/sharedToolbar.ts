import { _ModuleSupport } from 'ag-charts-community';
import { AbstractModuleInstance, type BBox, type DynamicContext, NativeWidget, getIconKey } from 'ag-charts-core';

import type { SharedToolbarSection } from './sharedToolbarTypes';

type ToolbarLayoutContext = Pick<_ModuleSupport.LayoutContext, 'layoutBox' | 'gutters'>;

export interface SharedToolbarWithSection<
    ButtonOptions extends _ModuleSupport.ToolbarButtonOptions = _ModuleSupport.ToolbarButtonOptions,
> extends Pick<
    _ModuleSupport.Toolbar<ButtonOptions>,
    | 'destroy'
    | 'addListener'
    | 'removeListener'
    | 'setHidden'
    | 'addToolbarListener'
    | 'updateButtons'
    | 'updateButtonByIndex'
    | 'toggleActiveButtonByIndex'
    | 'toggleButtonEnabledByIndex'
    | 'clearActiveButton'
> {
    layout: (layoutContext: ToolbarLayoutContext, padding?: number) => void;
    setButtonSize: (buttonSize: number | undefined) => void;
}

export class SharedToolbar extends AbstractModuleInstance {
    static readonly SECTION_ORDER: Array<SharedToolbarSection> = ['chartToolbar', 'annotations'];

    private readonly container: NativeWidget;
    private sharedToolbar?: _ModuleSupport.Toolbar<_ModuleSupport.ToolbarButtonOptions>;
    private readonly activeSections: Set<SharedToolbarSection> = new Set();
    private readonly sectionButtons: Record<SharedToolbarSection, Array<_ModuleSupport.ToolbarButtonOptions>> = {
        annotations: [],
        chartToolbar: [],
    };
    private readonly sectionButtonSize: Record<SharedToolbarSection, number | undefined> = {
        annotations: undefined,
        chartToolbar: undefined,
    };
    private firstLayoutSection?: SharedToolbarSection;
    // A later section can change its buttons in its own layout listener, after the column was measured.
    private columnLayout?: { layoutBox: BBox; left: number; right: number; y: number; width: number };

    // OPTIMIZATION: `getBounds().width` has no inline width, so it forces a sync reflow every
    // layout. The width depends on the rendered button content (the signature below), on text
    // metrics, and on the theme CSS variables the button styles read — the latter two are covered
    // by the resets below rather than the signature.
    private cachedWidth?: number;
    private cachedWidthSignature?: string;

    constructor(private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super();
        // TODO: Phase 3 "Common Widget Ancestor" - DOMManager should hand out this container as a Widget.
        // Not destroyed here: the element belongs to DOMManager, which removes it when the chart is destroyed.
        this.container = new NativeWidget(this.ctx.domManager.addChild('canvas-overlay', 'shared-toolbar'));
        this.container.setAriaRole('presentation');
        this.cleanup.register(
            ctx.eventsHub.on('font:load', () => this.invalidateWidthCache()),
            ctx.eventsHub.on('theme:params-change', () => this.invalidateWidthCache())
        );
    }

    public getSharedToolbar<ButtonOptions extends _ModuleSupport.ToolbarButtonOptions>(section: SharedToolbarSection) {
        if (!this.sharedToolbar) {
            this.createSharedToolbar();
        }

        return this.toolbarWithSection<ButtonOptions>(section);
    }

    private createSharedToolbar() {
        this.sharedToolbar = new _ModuleSupport.Toolbar(this.ctx, 'ariaLabelAnnotationsToolbar', 'vertical');
        this.sharedToolbar.addClass('ag-charts-shared-toolbar');

        this.container.addChild(this.sharedToolbar);

        this.cleanup.register(() => {
            if (!this.sharedToolbar) return;
            this.sharedToolbar.destroy();
            this.sharedToolbar = undefined;
        });
    }

    private toolbarWithSection<ButtonOptions extends _ModuleSupport.ToolbarButtonOptions>(
        section: SharedToolbarSection
    ): SharedToolbarWithSection<ButtonOptions> {
        const sharedToolbar = this.sharedToolbar!;

        const withSection = {
            layout: ({ layoutBox, gutters }: ToolbarLayoutContext, padding: number = 0) => {
                // Only perform the layout for the first section to call to prevent multiple shrinkings per update
                if (
                    this.firstLayoutSection != null &&
                    this.firstLayoutSection !== section &&
                    this.activeSections.has(this.firstLayoutSection)
                ) {
                    this.correctLayoutWidth(sharedToolbar, layoutBox);
                    return;
                }
                this.firstLayoutSection = section;

                const width = this.measureWidth(sharedToolbar);
                const { isRtl } = this.ctx.domManager;
                const columnLayout = {
                    layoutBox,
                    left: layoutBox.x,
                    right: layoutBox.x + layoutBox.width,
                    y: layoutBox.y,
                    width,
                };
                this.columnLayout = columnLayout;
                this.setColumnBounds(sharedToolbar, columnLayout);

                const gap = sharedToolbar.horizontalSpacing + padding;
                const side = isRtl ? 'right' : 'left';
                layoutBox.shrink(width + gap, side);
                gutters[side] = gap;
            },
            addToolbarListener: <K extends keyof _ModuleSupport.ToolbarEventMap>(
                eventType: K,
                handler: (event: _ModuleSupport.ToolbarEventMap<ButtonOptions>[K]) => void
            ) => {
                return sharedToolbar.addToolbarListener(eventType, (sharedEvent) => {
                    const sectionIndex = this.getSectionIndex(section, sharedEvent.button.index);
                    if (sectionIndex < 0) return;
                    const event = {
                        ...sharedEvent,
                        button: { ...this.sectionButtons[section][sectionIndex], index: sectionIndex },
                    };
                    handler(event as any);
                });
            },
            updateButtons: (buttons: ButtonOptions[]) => {
                this.sectionButtons[section] = buttons;
                this.updateSharedButtons(sharedToolbar);
            },
            updateButtonByIndex: (index: number, button: ButtonOptions) => {
                sharedToolbar.updateButtonByIndex(this.getIndex(section, index), this.withButtonSize(section, button));
            },
            setButtonSize: (buttonSize: number | undefined) => {
                if (this.sectionButtonSize[section] === buttonSize) return;
                this.sectionButtonSize[section] = buttonSize;
                this.updateSharedButtons(sharedToolbar);
            },
            toggleActiveButtonByIndex: (index: number) => {
                sharedToolbar.toggleActiveButtonByIndex(this.getIndex(section, index));
            },
            toggleButtonEnabledByIndex: (index: number, enabled: boolean) => {
                sharedToolbar.toggleButtonEnabledByIndex(this.getIndex(section, index), enabled);
            },
            setHidden: (hidden: boolean) => {
                if (hidden) {
                    this.activeSections.delete(section);
                } else {
                    this.activeSections.add(section);
                }
                sharedToolbar.setAriaLabelId(
                    this.activeSections.has('chartToolbar') ? 'ariaLabelFinancialCharts' : 'ariaLabelAnnotationsToolbar'
                );

                let sum = 0;

                for (const order of SharedToolbar.SECTION_ORDER) {
                    if (order !== section) {
                        sum += this.sectionButtons[order].length;
                        continue;
                    }

                    for (const index of this.sectionButtons[section].keys()) {
                        sharedToolbar.setButtonHiddenByIndex(sum + index, hidden);
                    }
                }
            },
            destroy: () => {
                withSection.setHidden(true);
                if (this.activeSections.size === 0) {
                    this.destroy();
                }
            },
            clearActiveButton: sharedToolbar.clearActiveButton.bind(sharedToolbar),
            addListener: sharedToolbar.addListener.bind(sharedToolbar),
            removeListener: sharedToolbar.removeListener.bind(sharedToolbar),
        };

        withSection.setHidden(false);

        return withSection;
    }

    private updateSharedButtons(sharedToolbar: _ModuleSupport.Toolbar<_ModuleSupport.ToolbarButtonOptions>) {
        const sharedButtons = SharedToolbar.SECTION_ORDER.flatMap((order) => {
            const buttons = this.sectionButtons[order];
            return this.sectionButtonSize[order] == null
                ? buttons
                : buttons.map((button) => this.withButtonSize(order, button));
        });
        sharedToolbar.updateButtons(sharedButtons);
    }

    private withButtonSize<ButtonOptions extends _ModuleSupport.ToolbarButtonOptions>(
        section: SharedToolbarSection,
        button: ButtonOptions
    ): ButtonOptions {
        const buttonSize = this.sectionButtonSize[section];
        return buttonSize == null ? button : { ...button, buttonSize };
    }

    private correctLayoutWidth(
        sharedToolbar: _ModuleSupport.Toolbar<_ModuleSupport.ToolbarButtonOptions>,
        layoutBox: BBox
    ) {
        const { columnLayout } = this;
        // Only correct the column placed earlier in this same pass (each pass has a new layout box).
        if (columnLayout?.layoutBox !== layoutBox) return;

        const width = this.measureWidth(sharedToolbar);
        const delta = width - columnLayout.width;
        if (delta === 0) return;

        columnLayout.width = width;
        this.setColumnBounds(sharedToolbar, columnLayout);
        // Only the column's width changes, so the gutter beside it stays as it is.
        layoutBox.shrink(delta, this.ctx.domManager.isRtl ? 'right' : 'left');
    }

    private setColumnBounds(
        sharedToolbar: _ModuleSupport.Toolbar<_ModuleSupport.ToolbarButtonOptions>,
        { left, right, y, width }: { left: number; right: number; y: number; width: number }
    ) {
        sharedToolbar.setBounds({ x: this.ctx.domManager.isRtl ? right - width : left, y, width });
    }

    private invalidateWidthCache() {
        this.cachedWidth = undefined;
    }

    private measureWidth(
        sharedToolbar: Pick<_ModuleSupport.Toolbar<_ModuleSupport.ToolbarButtonOptions>, 'getBounds' | 'clearWidth'>
    ): number {
        const signature = this.widthSignature();
        if (this.cachedWidth !== undefined && this.cachedWidthSignature === signature) {
            return this.cachedWidth;
        }

        // `getBounds()` prefers the inline width, so it must be cleared to measure the natural width.
        sharedToolbar.clearWidth();
        const width = sharedToolbar.getBounds().width;
        // A zero width means the toolbar isn't laid out yet; don't pin the cache to it.
        if (width === 0) return width;

        this.cachedWidth = width;
        this.cachedWidthSignature = signature;
        return width;
    }

    private widthSignature(): string {
        return SharedToolbar.SECTION_ORDER.map((section) => {
            const active = this.activeSections.has(section) ? '1' : '0';
            const size = this.sectionButtonSize[section] ?? '';
            const buttons = this.sectionButtons[section]
                .map((b) => `${b.label ?? ''}~${getIconKey(b.icon)}~${b.iconPosition ?? ''}`)
                .join(',');
            return `${section}:${active}:${size}:${buttons}`;
        }).join('|');
    }

    private getIndex(section: SharedToolbarSection, index: number) {
        let sum = 0;
        for (const order of SharedToolbar.SECTION_ORDER) {
            if (order === section) return sum + index;
            sum += this.sectionButtons[order].length;
        }
        return -1;
    }

    private getSectionIndex(section: SharedToolbarSection, index: number) {
        let sum = 0;
        for (const order of SharedToolbar.SECTION_ORDER) {
            if (order === section) {
                if (index >= sum + this.sectionButtons[section].length) return -1;
                return index - sum;
            }
            sum += this.sectionButtons[order].length;
        }
        return -1;
    }
}
