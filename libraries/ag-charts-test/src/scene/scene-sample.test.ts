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

const ring = (radius: number, cachedWidth: number): SerializedSceneNode => ({
    state: {
        type: 'path',
        props: {
            ...{ x: -cachedWidth / 2, y: -radius, width: cachedWidth, height: 2 * radius, opacity: 1, visible: true },
            ...{
                drawingMode: 'overlay',
                hasFill: false,
                hasStroke: true,
                clip: false,
                clipX: Number.NaN,
                clipY: Number.NaN,
            },
        },
        svgPath: `M ${-radius} 0 L 0 ${-radius} L ${radius} 0 L 0 ${radius} Z`,
    },
    children: [],
});

describe('createSceneWalk with pathOutline', () => {
    const sampleRing = (node: SerializedSceneNode, pathOutline: boolean) => {
        const result: SceneGeometrySample = new Map();
        createSceneWalk(accessor, { pathOutline })(result, 'root', group([node]));
        return [...result].find(([key]) => key !== 'root')?.[1];
    };

    it('reads the extent from the outline, ignoring a stale cached bounding box', () => {
        expect(sampleRing(ring(2, 250), true)).toEqual(sampleRing(ring(2, 4), true));
        expect(sampleRing(ring(2, 250), false)).not.toEqual(sampleRing(ring(2, 4), false));
    });

    it('still sees a change to the outline', () => {
        expect(sampleRing(ring(3, 4), true)).not.toEqual(sampleRing(ring(2, 4), true));
    });
});

describe('createSceneWalk with onSvgPath', () => {
    it('passes on the NaN coordinates the sampled geometry leaves out', () => {
        const node = ring(2, 4);
        if (node.state.type !== 'path') throw new Error('expected a path');
        node.state.svgPath += ' M 0 0 L 5 NaN';
        const paths: string[] = [];
        const result: SceneGeometrySample = new Map();
        createSceneWalk(accessor, { onSvgPath: (_, svgPath) => paths.push(svgPath) })(result, 'root', group([node]));

        expect(paths).toEqual([node.state.svgPath]);
        const [, geometry] = [...result].find(([key]) => key !== 'root')!;
        expect(geometry.height).toBe(4);
    });
});
