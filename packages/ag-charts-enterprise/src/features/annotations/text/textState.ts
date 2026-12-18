import { TextualPointStateMachine } from '../states/textualPointState';
import { type TextTypeDatum, anchoredTextDatum, textDatum } from './textDatum';
import type { TextScene } from './textScene';

export class TextStateMachine extends TextualPointStateMachine<TextTypeDatum, TextScene> {
    protected override createDatum() {
        return textDatum.create();
    }
}

export class AnchoredTextStateMachine extends TextualPointStateMachine<TextTypeDatum, TextScene> {
    protected override createDatum() {
        return anchoredTextDatum.create();
    }
}
