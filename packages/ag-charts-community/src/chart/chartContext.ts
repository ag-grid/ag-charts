import {
    AgDocument,
    CallbackCache,
    ChartRootWidget,
    type DynamicContext,
    EventEmitter,
    type Logger,
    type ModuleScope,
    ModuleType,
    type Mutex,
    ReactiveState,
    type RenderDeadline,
    Scene,
    type StrictHTMLElement,
    createDynamicContext,
    moduleMatchesChartType,
} from 'ag-charts-core';
import type { Group } from 'ag-charts-core';

import { ChartTypeOriginator } from '../api/preset/chartTypeOriginator';
import { HistoryManager } from '../api/state/historyManager';
import { StateManager } from '../api/state/stateManager';
import type { EventsHubMap } from '../core/eventsHub';
import { DOMManager } from '../dom/domManager';
import { ProxyInteractionService } from '../dom/proxyInteractionService';
import { LocaleManager } from '../locale/localeManager';
import type { ChartRegistry } from '../module/moduleContext';
import { VERSION } from '../version';
import { AxisManager } from './axis/axisManager';
import type { ChartService } from './chartService';
import type { ChartState } from './chartState';
import { DataService } from './data/dataService';
import { FontManager } from './fonts/fontManager';
import { FormatManager } from './formatter/formatManager';
import { ActiveManager } from './interaction/activeManager';
import { AnimationManager } from './interaction/animationManager';
import { CollapsedManager } from './interaction/collapsedManager';
import { HighlightManager } from './interaction/highlightManager';
import { InteractionManager } from './interaction/interactionManager';
import { TooltipManager } from './interaction/tooltipManager';
import { ZoomManager } from './interaction/zoomManager';
import { LabelManager } from './layout/labelManager';
import { LayoutManager } from './layout/layoutManager';
import { OptionsGraphService } from './optionsGraphService';
import { SeriesArea } from './series-area/seriesArea';
import { SeriesStateManager } from './series/seriesStateManager';
import type { Tooltip } from './tooltip/tooltip';
import { ChartValidations } from './validation/chartValidations';

interface ChartContextVars {
    chartType: string;
    scene?: Scene;
    root: Group;
    container?: HTMLElement;
    agDocument: AgDocument;
    styleContainer?: HTMLElement;
    styleNonce?: string;
    /** `false` for static mode: no `<style>` element is ever created. */
    injectStyles?: boolean;
    skipCss?: boolean;
    domMode?: 'normal' | 'minimal';
    withDragInterpretation: boolean;
    logger: Logger;
    moduleRegistry: ModuleScope;
    updateMutex: Mutex;
    renderDeadline: RenderDeadline;
    cssColorExpressions?: readonly string[];
}

type ChartHost = ChartService & { annotationRoot: Group; tooltip: Tooltip };

export function createChartContext(chart: ChartHost, vars: ChartContextVars): DynamicContext<ChartRegistry> {
    const ctx = createDynamicContext<ChartRegistry>();

    // Eager construction for services that must be alive from t=0; registration order matters, as
    // destroy runs in reverse-insertion order so dependents tear down before their dependencies.
    const eventsHub = new EventEmitter<EventsHubMap>();

    const chartState = new ReactiveState<ChartState>();
    chartState.setValue('activeItem', undefined);
    chartState.setValue('highlight', undefined);
    chartState.setValue('legendData', {});
    chartState.setValue('legendVisible', true);

    const domManager = new DOMManager(
        eventsHub,
        vars.styleNonce,
        vars.agDocument,
        vars.container,
        vars.styleContainer,
        vars.skipCss,
        vars.domMode,
        vars.cssColorExpressions,
        vars.injectStyles === false ? { logger: vars.logger, version: VERSION } : undefined
    );
    // Built here rather than in DOMManager, so bundles that reach DOMManager without a chart leave the widget tree out.
    const widgets = domManager.createRootWidget((elements, origin) => new ChartRootWidget(elements, origin));
    const canvasElement = domManager.addChild(
        'canvas',
        'scene-canvas',
        vars.scene?.canvas.element
    ) as HTMLCanvasElement & StrictHTMLElement;
    const scene =
        vars.scene ??
        new Scene({ canvasElement, pixelRatio: vars.agDocument.window.devicePixelRatio ?? 1 }, vars.logger);
    scene.setRoot(vars.root);

    // Owned by the options processing that created it and shared with the chart that replaces this
    // one on a type switch, so it must outlive this context's destroy cascade.
    ctx.ref('logger', vars.logger)
        .ref('renderDeadline', vars.renderDeadline)
        .constant('moduleRegistry', vars.moduleRegistry)
        .constant('eventsHub', eventsHub)
        .constant('agDocument', vars.agDocument)
        // `ref` keeps the host chart readable via `ctx.chartService` without the destroy cascade
        // looping back into `chart.destroy()`.
        .ref('chartService', chart)
        .ref('annotationRoot', chart.annotationRoot)
        .constant('chartState', chartState)
        .constant('domManager', domManager)
        // Scene lifecycle is managed by `Chart.destroy()` — it may strip-without-destroy
        // when transferable resources are preserved across chart-type switches.
        .ref('scene', scene)
        // DOMManager owns the widget tree and destroys it.
        .ref('widgets', widgets);

    ctx.service('validations', (c) => new ChartValidations(c))
        .service('callbackCache', (c) => new CallbackCache(c.logger))
        .service('formatManager', () => new FormatManager())
        .service('seriesStateManager', () => new SeriesStateManager())
        .service('stateManager', (c) => new StateManager(c.logger))
        .service('labelManager', (c) => new LabelManager(c))
        .service('interactionManager', () => new InteractionManager())
        .service('optionsGraphService', (c) => new OptionsGraphService(c.logger))
        .service('chartTypeOriginator', (c) => new ChartTypeOriginator(chart, c.logger))
        .service('axisManager', (c) => new AxisManager(c.eventsHub, vars.root))
        .service('highlightManager', (c) => new HighlightManager(c))
        .service('layoutManager', (c) => new LayoutManager(c.eventsHub))
        .service('localeManager', (c) => new LocaleManager(c.eventsHub, c.logger))
        .service('historyManager', (c) => new HistoryManager(c))
        .service('collapsedManager', (c) => new CollapsedManager(c.eventsHub, c.chartService))
        .service(
            'animationManager',
            (c) => new AnimationManager(c.agDocument, c.interactionManager, vars.updateMutex, c.logger)
        )
        .service('activeManager', (c) => new ActiveManager(c))
        .service('proxyInteractionService', (c) => new ProxyInteractionService(c))
        .service('fontManager', (c) => new FontManager(c))
        .service('tooltipManager', (c) => new TooltipManager(c.eventsHub, c.localeManager, c.domManager, chart.tooltip))
        .service('dataService', (c) => new DataService<any>(c.eventsHub, chart, c.animationManager, c.logger))
        .service('zoomManager', (c) => new ZoomManager(c));

    if (vars.withDragInterpretation) {
        widgets.enableDragInterpretation();
    }

    // Built eagerly: it attaches its scene nodes and listeners on construction.
    ctx.constant('seriesArea', new SeriesArea(ctx));

    // A scene transferred from a previous chart still points at that chart's logger.
    if (vars.scene) scene.setLogger(vars.logger);

    // Module services and registrations follow the core registry but precede any consumer reading the context.
    vars.moduleRegistry.installServices(ctx, vars.chartType);
    for (const module of vars.moduleRegistry.listModulesByType(ModuleType.Plugin)) {
        if (moduleMatchesChartType(module, vars.chartType)) {
            module.register?.(ctx);
        }
    }

    return ctx;
}
