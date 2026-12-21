import type { LongTapInterpreter } from '../dom/longTapInterpreter';
import type { AxisID } from '../identity/idBranding';
import { AxisWidget } from './axisWidget';
import { Widget } from './widget';

// The element standing in for the canvas in the accessibility tree (`role="figure"`).
export class CanvasProxyWidget extends Widget {
    private readonly axes = new Map<AxisID, AxisWidget>();
    longTapInterpreter?: LongTapInterpreter;

    constructor(
        elem: HTMLElement,
        private readonly seriesBoundsWidget: Widget
    ) {
        super(elem);
        this.adoptChild(seriesBoundsWidget);
    }

    acquireAxisWidget(axisId: AxisID): AxisWidget {
        let axis = this.axes.get(axisId);
        if (axis == null) {
            axis = new AxisWidget();
            axis.addClass('ag-charts-proxy-elem', 'ag-charts-proxy-axis');
            axis.setAriaRole('presentation');
            // Each new axis goes straight after the series area, ahead of the axes added before it.
            this.addChildAfter(axis, this.seriesBoundsWidget);
            this.axes.set(axisId, axis);
        }
        return axis;
    }

    protected override onChildRemoved(child: Widget) {
        for (const [axisId, axis] of this.axes) {
            if (axis === child) this.axes.delete(axisId);
        }
    }

    protected override destructor() {
        this.longTapInterpreter?.destroy();
        this.axes.clear();
    }
}
