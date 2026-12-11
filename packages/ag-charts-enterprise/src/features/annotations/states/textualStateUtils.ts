export function guardCancelAndExit({ key }: { key: string }) {
    return key === 'Escape';
}

export function guardSaveAndExit({ key, shiftKey }: { key: string; shiftKey: boolean }) {
    return !shiftKey && key === 'Enter';
}

export function hasTypedText({ textInputValue }: { textInputValue?: string }) {
    return textInputValue != null && textInputValue.length > 0;
}
