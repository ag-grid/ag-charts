import { describe, expect, it } from 'vitest';

import { type SceneGeometrySample, type SerializedSceneNode, createSceneWalk } from './scene-sample';

const line = (x1: number, { visible = true, opacity = 1 } = {}): SerializedSceneNode => ({
    state: {
        type: 'line',
        props: { x1, y1: 0, x2: x1, y2: 10, visible, opacity, drawingMode: 'overlay', hasFill: false, hasStroke: true },
    },
    children: [],
});

const group = (children: SerializedSceneNode[], { visible = true, opacity = 1 } = {}): SerializedSceneNode => ({
    state: { type: 'group', props: { visible, opacity } },
    children,
});

const accessor = {
    state: (node: SerializedSceneNode) => node.state,
    children: (node: SerializedSceneNode) => node.children,
    name: (node: SerializedSceneNode) => node.name,
    datumId: (node: SerializedSceneNode) => node.datumId,
};

function sample(root: SerializedSceneNode, drawnOnly: boolean) {
    const result: SceneGeometrySample = new Map();
    createSceneWalk(accessor, { drawnOnly })(result, 'root', root);
    return new Map([...result].filter(([key]) => key !== 'root'));
}

describe('createSceneWalk', () => {
    const scene = group([
        line(1, { visible: false }),
        line(2),
        line(3, { opacity: 0 }),
        group([line(4)], { visible: false }),
        group([line(5)], { opacity: 0 }),
        line(6),
    ]);

    it('samples every node by default', () => {
        expect(sample(scene, false).size).toBe(8);
    });

    it('skips undrawn nodes and their descendants, numbering drawn siblings only', () => {
        const drawn = sample(scene, true);
        expect([...drawn.keys()]).toEqual(['root/line[]', 'root/line[#2]']);
        expect([...drawn.values()].map(({ x1 }) => x1)).toEqual([2, 6]);
    });

    it('still sees a change to a drawn node', () => {
        const moved = group([line(1, { visible: false }), line(7), line(6)]);
        expect(sample(moved, true)).not.toEqual(sample(scene, true));
    });
});
