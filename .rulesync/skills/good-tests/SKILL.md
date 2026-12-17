---
targets: ['*']
name: good-tests
description: 'Style guide on how to write good tests: DAMP-not-DRY, black-box testing through the public API, when loops, test.each and beforeEach/afterEach help or hurt, repetitive steps, nested assertions and typing. Use when writing, reviewing or refactoring unit (*.test.ts) or e2e (*.spec.ts) tests.'
---

# DAMP-not-DRY

Definitions:

- DRY principle (Don't Repeat Yourself): Code should be modularised to keep the cost of modification and maintenance low.

- DAMP principle (Descriptive and Meaningful Phrases): Emphasises readability over uniqueness by introducing
  redundancies.

Favour a DAMP-not-DRY style when writing tests. Try to decouple reproduction steps (i.e. "what are we testing?") from
computational logic (i.e. "how are we testing it?"); this helps the reader to quickly understand the purpose of a test
by reasoning at an abstract level.

Keep `expect` calls in test cases as much as possible. Exceptions: initialisation, utility/helpers.

Bad Example:
```ts
function checkChartState(expectation: unknown) {
  const result = chart.foobar(); // imagine this is many lines long.
  expect(result).toBe(expectation); // BAD! Should be in test()
}

// BAD (usually). for-loop is DRY-not-DAMP. OKAY in some use cases (see Repetition).
for (const t of someList) {
  test(t.name, async () => {
    // OKAY for individual tests that need custom initialisation.
    // BAD for initialising multiple tests the same way.
    chart = await createChart();
    expect(chart).toBeDefined();

    // BAD! Too much logic in the repro-steps.
    const centerX = t.offsetX + (chart.width / 2);
    const centerY = t.offsetY + (chart.height / 2);
    await clickAction(centerX, centerY)(chart);
    await waitForChartStability(chart);

    // BAD! Test failures will reference a line number shallower in the call stack, which is more difficult to debug.
    checkChartState(t.expectation);
  });
}
```

Good Example:
```ts
function popChartState() {
  expect(chart).toHaveProperty('foobar'); // OKAY for verifying helper's assumptions
                                          // to perform the required logic here.
  return chart.foobar(); // imagine this is many lines long.
}

// The author MAY choose to inline utility functions within the '*.test.ts' file.
// This is especially GOOD when the tests have very peculiar reproduction steps or
// OKAY when only one '*.test.ts' file requires this utility.
// However, it's BAD if the utility function is very commonly copied and/or reused.
async function clickCenter(offsetX: number, offsetY: number) {
  const centerX = offsetX + (chart.width / 2);
  const centerY = offsetY + (chart.height / 2);
  await clickAction(centerX, centerY)(chart);
  await waitForChartStability(chart);
}

describe('my collection', () => {
  beforeEach(async () => {
    chart = await createChart();
    expect(chart).toBeDefined(); // OKAY for initialisation
  });

  test('my first test', async () => {
    await clickCenter(10, 10);
    expect(popChartState()).toBe(something);
  });

  test('my other test', async () => {
    await clickCenter(20, 20);
    expect(popChartState()).toBe(somethingElse);
  });
});
```

Note that the DRY principle is still applicable in tests, such as for utility functions. The key motivation is that tests
do not have tests, so the correctness of a test must be verified manually by the reader. Therefore, it should be trivial
for humans to immediately see if the test is correct with very minimal cognitive effort.

# Wording

Both `it` and `test` variants are permitted. There's a slight preference towards wording the code in a way that
structures like natural language, but there's flexibility on this. The intent is to make it quick to skim and easy to
understand.

Good Example:
```ts
// GOOD! "test double clicks" is a sentence in natural language.
test('double clicks', () => {
  // ...
});

// GOOD! "it should do stuff when double clicking" is also a natural language sentence.
it('should do stuff when double clicking', () => {
  // ...
});
```

Steps and assertions lean towards this preference too.

Good Example:
```ts
test('example 1', () => {
  // OKAY to inline complex logic, so long as these lines are not unreasonably duplicated in many other places.
  const complicatedInitialisationPart1 = doInit();
  const part2 = moreInit(complicatedInitialisationPart1);
  const part3 = evenMoreInit(complicatedInitialisationPart1, part3);
  const currentState = part3.getState();

  // GOOD! The assertion is structured like a natural language "expect current state to equal five", so
  // it's very easy to read.
  expect(currentState).toEqual(5);
})

test('example 2', () => {
  // OKAY! Permitted within reason when it makes sense
  await clickAction(100, 200)(chart);

  // GOOD! This describes the steps in a similar structure to how you would in natural language.
  // The `await` keyword doesn't follow natural language structuring, but that's OKAY.
  await clickFirstLegendItem();

  // OKAY! It's not a natural language sentence, but inlining actual & expected values can help speed up skimming.
  expect(retrieveSomething()).toMatchObject({ foobar: 'foorbar' })
})
```

# Black Box Testing

Avoid white-box testing (reflection / introspection). AG Charts internals generally do not have formal invariants and
therefore assumptions of internals should be avoided. Favour black-box testing of the public AG Charts API instead
(i.e. good tests use the public API like a real end-user). Exceptions are allowed for general-purpose utilities that
implement formal mathematical operations, core utilities or standards (e.g. an internal `lerp` function, a custom string
`join()` utility, or an ISO-8601 date parser).

Introspection is permitted (within reason) to help with black-box assertions, but introspection itself should not be
asserted.

Bad Example:
```ts
test('my example', async () => {
  chart = await createChart();

  // BAD! Test checks internal invariants of the chart object
  expect((chart as any).ctx.someInternalThing.x).toBe(10);
});
```

Acceptable Example:
```ts
test('my example', async () => {
  chart = await createChart();

  // OKAY, in this case the internals are used only to assist with web-browser emulation/automation.
  await clickAtX((chart as any).ctx.someInternalThing.x);
  expect(chart.getState()).toBe(something);
});
```

Introspecting the internals through public APIs is also permitted. It all depends on how the value is
retrieved. Anything delivered through the public API (callback argument, event, getter, ...) may be asserted. Generated
values or undocumented APIs are also permitted, but discouraged when an alternative documented public API exists.

Acceptable Example:
```ts
it('should generate default ID', async () => {
  chart = await createChart(); // init 1 bar series with a click listener mock in variable `clickMock`.
  await clickSomething();
  expect(clickMock).toHaveBeenCalledWith(expect.objectContaining({ seriesId: 'BarSeries-1' }));
});
```

Bad Example:
```ts
  // BAD! Same value, but reached by introspection rather than delivered by the API.
  expect((deproxy(chart) as any).series[0].id).toBe('BarSeries-1');
```

Inlining introspection within tests is permitted within reason. In some cases, such as for common introspection methods
that are widely used across lots of tests, the author may want to consider using a shared accessor. The intent is to
improvement maintainability by reducing the number of failure points.

Bad Example:
```ts
// BAD! The `(chart as any).some.introspection.stuff` is repeated way too often
test('example1', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
})
test('example2', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
})
test('example3', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
})
test('example4', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
})
// ... a dozen more similar tests
```

Good Example:
```ts
// GOOD! The `(chart as any).some.introspection.stuff` intropection is implemented by a shared function
import { getSomeIntrospectionStuff } from './myExampleAccessor'

test('example1', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
})
test('example2', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
})
test('example3', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
})
test('example4', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
})
// ... a dozen more similar tests
```

Shared accessors are not required, they should be used when it's reasonable to do so.

Example:
```ts
import { example1Accessor, example2Accessor, example3Accessor } from './myExampleAccessor'

// BAD! The usefulness of many single-use accessors is questionable, as it does not effectively address single point of failure concern.
test('example1', () => {
  const value = example1Accessor(chart);
})
test('example2', () => {
  const value = example2Accessor(chart);
})
test('example3', () => {
  const value = example3Accessor(chart);
})
// ... a dozen more similar tests

// OKAY, a shared accessor used by only a handful of tests is argubly low-value.
test('example4', () => {
  const value = (chart as any).some.rare.use.case;
})
test('example5', () => {
  const value = (chart as any).some.rare.use.case;
})
```

# Repetition

## Loops and Fixtures

Both `for`/`test.each` and `beforeEach`/`afterEach` are permitted to reduce repetition. The pattern used broadly depends
on what the test is doing.

Good Example (such as in lower-level unit tests):
```ts
// We have a function `add()`, and we want to step multiple input/output permutations on that function.
test.each([
  [2, 3, 5],
  [5.5, 5.5, 11],
  [-3, 10, 7],
  // ...
])('%s + %s = %s', (operand1, operand2, result) => {
  // GOOD! Very obvious inputs & output
  expect(add(operand1, operand2)).toBe(result);
});
```

Also Good Example:
```ts
// GOOD! Using a template literal allows the author to customise preformatted text alignment (without being
// auto-formatted by a tool like prettier). Note how all decimal points '.' are aligned; this is much easier
// for humans to read.
test.each`
  operand1 | operand2 | result
  ${ 2.0}  | ${ 3.0}  | ${ 5}
  ${ 5.5}  | ${ 5.5}  | ${11}
  ${-3.0}  | ${10.0}  | ${ 7}
`('$operand1 + $operand2 = $result', ({ operand1, operand2, result }) => {
  expect(add(operand1, operand2)).toBe(result);
});
```

Acceptable Example (such as in higher-level e2e tests):
```ts
describe('name of grouping', () => {
  beforeEach(() => {
    // all application test initialisation like `createChart` or `openPage`
    // ...
  });
  test.each([
    [1, '2020'],
    [2, '2021'],
    [3, '2022'],
    // ...
  ])('setting %s retrieves %s', (inputValue, expectedValue) => {
    // GOOD! Simple and easy-to-follow input/output structure.
    chart.setSomething(inputValue);
    expect(chart.retrieveSomething()).toBe(expectedValue);
  });
});
```

Bad Example:
```ts
test.each([
  ['test-name1', 2, ['ArrowLeft'], 'A'],
  ['test-name2', 2, ['ArrowLeft', 'ArrowRight'], 'B'],
  ['test-name3', 1, ['ArrowUp'], 'C'],
])('%s', (testname, tabPressCount, extrakeys, expected) => {
  // BAD! Conditions like these are a big red flag: One should seriously question whether "test-name3" belongs in this
  // test-suite grouping if it needs this special case; a separate and distinct test() fixture for "test-name3" is
  // probably best.
  let myOptions: AgChartOptions;
  if (testname === 'test-name3') {
    myOptions = makeSpecialOptions();
  } else {
    myOptions = makeDefaultOptions();
  }
  createMyChart(myOptions);

  // BAD! Whenever possible, avoid logic inside the test(). Favour very step-by-step instructions.
  for (let i = 0; i < tabPressCount; i++) {
    // OKAY. Not forbidden, but suspicious. Is the test trying to initialise focus? Or are we specifically testing the
    // Tab key? If it's the former, then using a utility function like `tabIntoSeriesArea()` or `tabIntoLegend()` might
    // make more sense.
    pressKey('Tab');
  }

  // BAD in most cases, but OKAY in some cases. E.g. writing DAMP `pressKey('ArrowLeft');pressKey('ArrowRight');` is
  // usually sufficiently readable, but a utility like `pressKeys(extrakeys)` with an internal for-loop may also be
  // sensible.
  for (const k of extrakeys) {
    pressKey(k);
  }

  expect(getSomething()).toBe(expected);
});
```

Good Example:
```ts
import { tabIntoSeriesArea, tabIntoLegend } from 'util.ts';

// GOOD! The special-case "test-name3" is unrelated and kept on its own.
test('test-name3', async () => {
  await createMyChart(makeSpecialOptions());
  await tabIntoSeriesArea();
  await pressKey('ArrowLeft');
  await pressKey('ArrowRight');
  expect(getSomething()).toBe('B');
});

describe('name of test grouping', () => {
  beforeEach(async () => {
    await createMyChart(makeDefaultOptions());
    await tabIntoLegend();
  });
  test('test-name1', async () => {
    await pressKey('ArrowLeft');
    expect(getSomething()).toBe('A');
  });
  test('test-name2', async () => {
    await pressKey('ArrowLeft');
    await pressKey('ArrowRight');
    expect(getSomething()).toBe('B');
  });
});
```

Acceptable Example:
```ts
describe('name of test grouping', () => {
  beforeEach(async () => {
    await createMyChart(makeDefaultOptions());
    await tabIntoLegend();
  });

  // Using for/test.each is especially GOOD if the reproduction steps never change, only the inputs & outputs.
  test.each([
    [inputA1, inputA2, outputA1, outputA2],
    [inputB1, inputB2, outputB1, outputB2],
  ])('input %s output %s', (inputStart, inputEnd, expectedIntermediateOutput, expectedFinalOutput) => {
    // GOOD! Very clear input-and-output; very clear action-and-effect.
    startMouseDrag(inputStart);
    expect(getSomething()).toBe(expectedIntermediateOutput);

    // OKAY! Multiple steps are permitted.
    endMouseDrag(inputEnd);
    expect(getSomething()).toBe(expectedFinalOutput);
  });
});
```

Be aware that overdoing `test.each` can make things trickier for humans to read quickly.

Bad Example:
```ts
test.each([
  // BAD! The input is long and styled like an object list instead of a table.
  {
    name: 'prefers the ariaLabel over the title',
    x: { ariaLabel: 'Months', title: { text: 'Title' } },
    expected: 'Months',
  },
  // BAD! prettier formatter line-wrapping is inconsistent. To find matching inputs/outputs (`x`/`expected`), human eyes
  // not only need to scan up & down but also left & right to find what they are looking for.
  { name: 'falls back to the title', x: { title: { text: 'Title' } }, expected: 'Title' },
  {
    name: 'falls back to the title for an empty ariaLabel',
    x: { ariaLabel: '', title: { text: 'Title' } },
    expected: 'Title',
  },
  {
    name: 'uses the formatted title',
    x: { title: { text: 'Title', formatter: () => 'Formatted' } },
    expected: 'Formatted',
  },
  { name: 'is unset without an ariaLabel or title', x: {}, expected: null },
  {
    name: 'is unset when the title is disabled',
    x: { title: { enabled: false, text: 'Title' } },
    expected: null,
  },
])('$name', async ({ x, expected }) => {
  await createChart(monthsOptions(x));
  expect(getTickListOf(FIRST_MONTH).getAttribute('aria-label')).toBe(expected);
});
```

Good Example:
```ts
// GOOD! Repetitive test steps use DRY-ness:
function getAriaLabel() {
  return getTickListOf(FIRST_MONTH).getAttribute('aria-label');
}
async function createChartWithXAxis(x) {
  await createChart(monthsOptions(x));
}

// GOOD! The content of each `test` is so short (just 2 lines) that DRY-ing them up is not worthwhile.
test('prefers the ariaLabel over the title', async () => {
  // GOOD! name, input, output and steps are all beside each other, minimising necessary eye movements.
  await createChartWithXAxis({ ariaLabel: 'Months', title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Months');
});
test('falls back to the title', async () => {
  await createChartWithXAxis({ title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Title');
});
test('falls back to the title for an empty ariaLabel', async () => {
  await createChartWithXAxis({ ariaLabel: '', title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Title');
});
test('uses the formatted title', async () => {
  await createChartWithXAxis({ title: { text: 'Title', formatter: () => 'Formatted' } });
  expect(getAriaLabel()).toBe('Formatted');
});
test('is unset without an ariaLabel or title', async () => {
  await createChartWithXAxis({});
  expect(getAriaLabel()).toBe(null);
});
test('is unset when the title is disabled', async () => {
  await createChartWithXAxis({ title: { enabled: false, text: 'Title' } });
  expect(getAriaLabel()).toBe(null);
});
```

## Repetitive Steps

Repeated steps can use either a repeat-utility or copy/paste the steps verbatim:

Good Example:
```ts
// The `repeat` utility will call a function N times in a loop
import { repeat } from 'util.ts';

it('should do something 7 times', () => {
  // GOOD! It's immediately obvious to human readers that doTheThing() is run seven times.
  repeat(7, () => doTheThing());
  expect(actual).toBe(expected);
});
```

Acceptable Example:
```ts
it('should do something 2 times', () => {
  // OKAY! It's very obvious to the human readers that doTheThing() is run twice.
  // GOOD for a small number of repetitions.
  doTheThing();
  doTheThing();
  expect(actual).toBe(expected);
});
```

Bad Example:
```ts
it('should do something many times', () => {
  // BAD! Far too repetitive, and it's not immediately obvious to human readers that doTheThing() is run ten times.
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  doTheThing();
  expect(actual).toBe(expected);
});
```

## Nested Assertions

In some cases, nesting test assertions MAY be desirable.

Acceptable Example:
```ts
test('test name', () => {
  doTest(); // okay if `doTest` is fairly small, not too complicated, or not too significant.
  expect(popEvents()).toEqual(expectedEvents);
  expect(getChartState()).toEqual(expectedChartState);
  expect(takeScreenshot()).toMatchImageSnapshot();
  expect(exportSvg()).toMatchXML(expectedSvgExport);
});
```

Good Example:
```ts
describe('test name', () => {
  beforeEach(() => {
    doTest(); // e.g. a more complex test with lots of initialisation, complexity, and/or significantly large steps.
  });
  test('events', () => {
    expect(popEvents()).toEqual(expectedEvents);
  });
  test('state', () => {
    expect(getChartState()).toEqual(expectedChartState);
  });
  test('screenshot', () => {
    expect(takeScreenshot()).toMatchImageSnapshot();
  });
  test('svg', () => {
    expect(exportSvg()).toMatchXML(expectedSvgExport);
  });
});
```

The intent here is to speed up testing by raising failures in parallel rather than in sequence. E.g. if all four
assertions are broken, the developer/agent needs to fix the test, re-run the test, see a new failure (i.e. the next
failure), and repeat... which can be counterproductive.

This is particularly useful for tests of large and complex objects where lots of things can go wrong. For example,
objects returned by `AgCharts.create` can have various parts worth testing: an API state, an event queue, a
canvas/bitmap, a scene representation, a DOM sub-tree, and so on... Although these various parts are related to one
another, they often operate independently and can fall out of sync with one another. In other words, it is easy to
accidentally commit a change that breaks something like canvas-rendering without breaking the API state or event
dispatching. Therefore testing these large expensive parts in parallel is valuable.

The important thing is not to overdo this.

Bad Example (overdone):
```ts
describe('my simple test', () => {
  let x: number;
  let y: number;
  beforeEach(() => {
    [x, y] = doSomethingWithCoordinates();
  });
  // BAD! The `[x, y]` object can simply be matched with `[20, 100]`
  test('x', () => { expect(x).toBe(20); });
  test('y', () => { expect(y).toBe(100); });
});

describe('my more complex test', () => {
  let myStringBuilder: StringBuilder;
  beforeEach(() => {
    myStringBuilder = new StringBuilder();
    myStringBuilder.setDelimiter(' ');
    myStringBuilder.append('I am adding');
    myStringBuilder.append(3);
    myStringBuilder.append('string components.');
  });
  // BAD! Unless the StringBuilder getters are highly sophisticated, the assertion nesting is probably overdone.
  test('delimiter', () => {
    expect(myStringBuilder.getDelimiter()).toBe(' ');
  });
  test('capacity', () => {
    expect(myStringBuilder.getCapacity()).toBeGreaterThanOrEqual(3);
  });
  test('components', () => {
    expect(myStringBuilder.getComponents()).toEqual(['I am adding', 3, 'string components.']);
  });
  test('render', () => {
    expect(myStringBuilder.buildRender()).toEqual('I am adding 3 string components.');
  });
});
```

Good Example (not overdone):
```ts
test('my simple test', () => {
  // GOOD! Simple one-liner test.
  expect(doSomethingWithCoordinates()).toEqual([20, 100]);
});

test('my more complex test', () => {
  // GOOD, assuming that running this unit test is relatively fast & cheap.
  const myStringBuilder = new StringBuilder();
  myStringBuilder.setDelimiter(' ');
  myStringBuilder.append('I am adding');
  myStringBuilder.append(3);
  myStringBuilder.append('string components.');

  // GOOD if the test object supports this (but not strictly required).
  // Multiple failing assertions would all be reported in one run.
  expect(myStringBuilder).toMatchObject({
    delimiter: ' ',
    capacity: matchLargerOrEqual(3),
    components: ['I am adding', 3, 'string components.'],
    render: 'I am adding 3 string components.',
  });

  // Also GOOD alternative, particularly for functions that compute a value rather than simply retrieve a value
  // (e.g. like `buildRender()`)
  expect(myStringBuilder.getDelimiter()).toBe(' ');
  expect(myStringBuilder.getCapacity()).toBeGreaterThanOrEqual(3);
  expect(myStringBuilder.getComponents()).toEqual(['I am adding', 3, 'string components.']);
  expect(myStringBuilder.buildRender()).toEqual('I am adding 3 string components.');
});
```

# Typing

Using TypeScript assertions like `as` or `noNull!` is permitted (within reason), but using the `Caster` utility is
preferable when applicable. Where practical, assumptions about typing should be verified.

Acceptable Example:
```ts
function getNodePoint(datumIndex: number) {
  const series = (chart as any).series[0]; // `as any` permitted, but not ideal.
  const node = series.getNodeData()[datumIndex]!; // `!` permitted, but not ideal.
  return node.point;
}
```

Good Example:
```ts
import { Caster } from 'ag-charts-test';

function getNodePoint(datumIndex: number) {
  // GOOD! All assumptions regarding the typing of `chart` are explicitly declared:
  const series: BarSeries = new Caster(chart)
    .cast(Chart)
    .accessProperty('series')
    .cast(Array)
    .accessProperty('0')
    .cast(BarSeries)
    .value;

  // GOOD! The `node!` assumption is verified immediately after usage. Using `!` during initialisation is ideal here,
  // because it means that `!` is no longer necessary for each follow-up `node` usage.
  const node = series.getNodeData()[datumIndex]!;
  expect(node).toBeDefined();

  return node.point; // no need to write `node!.point`
}
```
