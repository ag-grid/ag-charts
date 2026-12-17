import { TextualPointStateMachine } from '../states/textualPointState';
import { type NoteTypeDatum, anchoredNoteDatum, noteDatum } from './noteDatum';
import type { NoteScene } from './noteScene';

export class NoteStateMachine extends TextualPointStateMachine<NoteTypeDatum, NoteScene> {
    protected override createDatum() {
        return noteDatum.create();
    }
}

export class AnchoredNoteStateMachine extends TextualPointStateMachine<NoteTypeDatum, NoteScene> {
    protected override createDatum() {
        return anchoredNoteDatum.create();
    }
}
