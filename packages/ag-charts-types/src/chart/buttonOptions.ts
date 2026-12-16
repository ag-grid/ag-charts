import type { AgIcon } from './icons';
import type { ContextDefault } from './types';

export type AgIconPosition = 'before' | 'after';

export interface ToolbarButton {
    /** Icon to display on the button. */
    icon?: AgIcon;
    /**
     * Position of the icon, before or after the label.
     *
     * Default: `'before'`
     */
    iconPosition?: AgIconPosition;
    /** Text label to display on the button. */
    label?: string;
    /** Text label to announce in screen readers. */
    ariaLabel?: string;
    /** Tooltip text to display on hover over the button. */
    tooltip?: string;
}

export interface ToolbarSwitch extends ToolbarButton {
    /** Overrides for the switch-button when checked. */
    checkedOverrides?: ToolbarButton;
}

export interface AgToolbarButtonActionEvent<TContext = ContextDefault> {
    /** The DOM event that pressed the button. */
    event: Event;
    /** Whether the switch is on after the press. Not set for a button. */
    checked?: boolean;
    /** The `context` value supplied in the chart options. */
    context?: TContext;
}
