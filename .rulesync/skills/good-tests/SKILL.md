---
targets: ['*']
name: good-tests
description: 'Style guide on how to write good tests: DAMP-not-DRY, black-box testing through the public API, when loops, test.each and beforeEach/afterEach help or hurt, repetitive steps, soft assertions and typing. Apply only when the user explicitly asks for the good-tests skill; do not load it otherwise.'
claudecode:
  disable-model-invocation: true
---

# 1. DAMP-not-DRY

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
  expect(result).toBe(expectation); // BAD! Should be in it()
}

// BAD (usually): the for-loop is DRY-not-DAMP. OKAY in some use cases (see Repetition).
for (const t of someList) {
  it(t.name, async () => {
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

  it('my first test', async () => {
    await clickCenter(10, 10);
    expect(popChartState()).toBe(something);
  });

  it('my other test', async () => {
    await clickCenter(20, 20);
    expect(popChartState()).toBe(somethingElse);
  });
});
```

Note that the DRY principle is still applicable in tests, such as for utility functions. The key motivation is that tests
do not have tests, so the correctness of a test must be verified manually by the reader. Therefore, it should be trivial
for humans to immediately see if the test is correct with very minimal cognitive effort.

# 2. Wording

Both `it` and `test` variants are permitted. There's a slight preference towards wording the code in a way that
reads like natural language, but there's flexibility on this. The intent is to make it quick to skim and easy to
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
it('example 1', () => {
  // OKAY to inline complex logic, so long as these lines are not unreasonably duplicated in many other places.
  const complicatedInitialisationPart1 = doInit();
  const part2 = moreInit(complicatedInitialisationPart1);
  const part3 = evenMoreInit(complicatedInitialisationPart1, part2);
  const currentState = part3.getState();

  // GOOD! The assertion is structured like a natural language "expect current state to equal five", so
  // it's very easy to read.
  expect(currentState).toEqual(5);
});

it('example 2', async () => {
  // OKAY! Permitted within reason when it makes sense.
  await clickAction(100, 200)(chart);

  // GOOD! This describes the steps in a similar structure to how you would in natural language.
  // The `await` keyword doesn't follow natural language structuring, but that's OKAY.
  await clickFirstLegendItem();

  // OKAY! It's not a natural language sentence, but inlining actual & expected values can help speed up skimming.
  expect(retrieveSomething()).toMatchObject({ foobar: 'foobar' });
});
```

# 3. Black Box Testing

Avoid white-box testing (reflection / introspection). AG Charts internals generally do not have formal invariants and
therefore assumptions of internals should be avoided. Favour black-box testing of the public AG Charts API instead
(i.e. good tests use the public API like a real end-user). Exceptions are allowed for general-purpose utilities that
implement formal mathematical operations, core utilities or standards (e.g. an internal `lerp` function, a custom string
`join()` utility, or an ISO-8601 date parser).

Introspection is permitted (within reason) to help with black-box assertions, but introspection itself should not be
asserted.

Bad Example:
```ts
it('my example', async () => {
  chart = await createChart();

  // BAD! Test checks internal invariants of the chart object
  expect((chart as any).ctx.someInternalThing.x).toBe(10);
});
```

Acceptable Example:
```ts
it('my example', async () => {
  chart = await createChart();

  // OKAY, in this case the internals are used only to assist with web-browser emulation/automation.
  await clickAtX((chart as any).ctx.someInternalThing.x);
  expect(chart.getState()).toBe(something);
});
```

Introspecting the internals through public APIs is also permitted. It all depends on how the value is
retrieved. Anything delivered through the public API (callback argument, event, getter, ...) may be asserted, including
implicit values that the user did not explicitly request, such as generated IDs, defaults and computed values.
Undocumented APIs are also permitted, but discouraged when an alternative documented public API exists.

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
improve maintainability by reducing the number of failure points.

Bad Example:
```ts
// BAD! The `(chart as any).some.introspection.stuff` is repeated way too often
it('example1', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
});
it('example2', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
});
it('example3', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
});
it('example4', () => {
  const value = (chart as any).some.introspection.stuff;
  // ...
});
// ... a dozen more similar tests
```

Good Example:
```ts
// GOOD! The `(chart as any).some.introspection.stuff` introspection is implemented by a shared function
import { getSomeIntrospectionStuff } from './myExampleAccessor';

it('example1', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
});
it('example2', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
});
it('example3', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
});
it('example4', () => {
  const value = getSomeIntrospectionStuff(chart);
  // ...
});
// ... a dozen more similar tests
```

Shared accessors are not required; they should be used when it's reasonable to do so.

Example:
```ts
import { example1Accessor, example2Accessor, example3Accessor } from './myExampleAccessor';

// BAD! The usefulness of many single-use accessors is questionable, as they do not effectively address the
// single-point-of-failure concern.
it('example1', () => {
  const value = example1Accessor(chart);
});
it('example2', () => {
  const value = example2Accessor(chart);
});
it('example3', () => {
  const value = example3Accessor(chart);
});
// ... a dozen more similar tests

// OKAY, a shared accessor used by only a handful of tests is arguably low-value.
it('example4', () => {
  const value = (chart as any).some.rare.use.case;
});
it('example5', () => {
  const value = (chart as any).some.rare.use.case;
});
```

# 4. Repetition

## 4.1. Loops and Fixtures

Both `for`/`test.each` and `beforeEach`/`afterEach` are permitted to reduce repetition. The pattern used broadly depends
on what the test is doing.

Good Example (such as in lower-level unit tests):
```ts
// We have a function `add()`, and we want to test multiple input/output permutations on that function.
it.each([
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
it.each`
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
  it.each([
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
it.each([
  ['test-name1', 2, ['ArrowLeft'], 'A'],
  ['test-name2', 2, ['ArrowLeft', 'ArrowRight'], 'B'],
  ['test-name3', 1, ['ArrowUp'], 'C'],
])('%s', (testname, tabPressCount, extraKeys, expected) => {
  // BAD! Conditions like these are a big red flag: one should seriously question whether "test-name3" belongs in this
  // test-suite grouping if it needs this special case; a separate and distinct it() fixture for "test-name3" is
  // probably best.
  let myOptions: AgChartOptions;
  if (testname === 'test-name3') {
    myOptions = makeSpecialOptions();
  } else {
    myOptions = makeDefaultOptions();
  }
  createMyChart(myOptions);

  // BAD! Whenever possible, avoid logic inside the it(). Favour very step-by-step instructions.
  for (let i = 0; i < tabPressCount; i++) {
    // OKAY. Not forbidden, but suspicious. Is the test trying to initialise focus? Or are we specifically testing the
    // Tab key? If it's the former, then using a utility function like `tabIntoSeriesArea()` or `tabIntoLegend()` might
    // make more sense.
    pressKey('Tab');
  }

  // BAD in most cases, but OKAY in some cases. E.g. writing DAMP `pressKey('ArrowLeft');pressKey('ArrowRight');` is
  // usually sufficiently readable, but a utility like `pressKeys(extraKeys)` with an internal for-loop may also be
  // sensible.
  for (const k of extraKeys) {
    pressKey(k);
  }

  expect(getSomething()).toBe(expected);
});
```

Good Example:
```ts
import { tabIntoSeriesArea, tabIntoLegend } from 'util.ts';

// GOOD! The special-case "test-name3" is unrelated and kept on its own.
it('test-name3', async () => {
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
  it('test-name1', async () => {
    await pressKey('ArrowLeft');
    expect(getSomething()).toBe('A');
  });
  it('test-name2', async () => {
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
  it.each([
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
it.each([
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

// GOOD! The content of each `it` is so short (just 2 lines) that DRY-ing them up is not worthwhile.
it('prefers the ariaLabel over the title', async () => {
  // GOOD! name, input, output and steps are all beside each other, minimising necessary eye movements.
  await createChartWithXAxis({ ariaLabel: 'Months', title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Months');
});
it('falls back to the title', async () => {
  await createChartWithXAxis({ title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Title');
});
it('falls back to the title for an empty ariaLabel', async () => {
  await createChartWithXAxis({ ariaLabel: '', title: { text: 'Title' } });
  expect(getAriaLabel()).toBe('Title');
});
it('uses the formatted title', async () => {
  await createChartWithXAxis({ title: { text: 'Title', formatter: () => 'Formatted' } });
  expect(getAriaLabel()).toBe('Formatted');
});
it('is unset without an ariaLabel or title', async () => {
  await createChartWithXAxis({});
  expect(getAriaLabel()).toBe(null);
});
it('is unset when the title is disabled', async () => {
  await createChartWithXAxis({ title: { enabled: false, text: 'Title' } });
  expect(getAriaLabel()).toBe(null);
});
```

## 4.2. Repetitive Steps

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

# 5. Soft Assertions

In some cases, soft or nested test assertions MAY be desirable. The examples below are Playwright e2e tests
(`*.spec.ts`); Vitest also supports `expect.soft`.

Acceptable Example:
```ts
test('test name', async ({ page }) => {
  await doTest(page); // OKAY if `doTest` is fairly small, not too complicated, or not too significant.
  expect(await popEvents(page)).toEqual(expectedEvents);
  expect(await getChartState(page)).toEqual(expectedChartState);
  await expect(page).toHaveScreenshot('test-name.png');
  expect(await exportSvg(page)).toMatchObject(expectedSvgExport);
});
```

Good Example:
```ts
test('test name', async ({ page }) => {
  await step1(page);
  // GOOD! All assertions are checked even if some fail.
  expect.soft(await popEvents(page)).toEqual(expectedEvents1);
  expect.soft(await getChartState(page)).toEqual(expectedChartState1);
  await expect.soft(page).toHaveScreenshot('test-name-step1.png');
  expect.soft(await exportSvg(page)).toMatchObject(expectedSvgExport1);
  // GOOD! Step 2 assertions depend on a successful Step 1, so ending the test early here makes sense.
  expect(test.info().errors).toHaveLength(0); // block step 2 if a soft assertion failure is detected.

  await step2(page);
  expect.soft(await popEvents(page)).toEqual(expectedEvents2);
  expect.soft(await getChartState(page)).toEqual(expectedChartState2);
  await expect.soft(page).toHaveScreenshot('test-name-step2.png');
  expect.soft(await exportSvg(page)).toMatchObject(expectedSvgExport2);
  expect(test.info().errors).toHaveLength(0);

  // and so on ...
});
```

Acceptable Example:
```ts
// OKAY in some situations (e.g. older tests), but usually discouraged.
test.describe('test name', () => {
  test.beforeEach(async ({ page }) => {
    // e.g. a more complex test with lots of initialisation, complexity, and/or significantly large steps.
    await doTest(page);
  });
  test('events', async ({ page }) => {
    expect(await popEvents(page)).toEqual(expectedEvents);
  });
  test('state', async ({ page }) => {
    expect(await getChartState(page)).toEqual(expectedChartState);
  });
  test('screenshot', async ({ page }) => {
    await expect(page).toHaveScreenshot('test-name.png');
  });
  test('svg', async ({ page }) => {
    expect(await exportSvg(page)).toMatchObject(expectedSvgExport);
  });
});
```

The intent here is to speed up testing by raising failures in parallel rather than in sequence. E.g. if all four
assertions are broken but only the first failure is reported, then the developer/agent needs to fix the failure, re-run
the test, see the next failure, and repeat... which can be counterproductive.

This is particularly useful for tests of large and complex objects where lots of things can go wrong. For example,
objects returned by `AgCharts.create` can have various parts worth testing: an API state, an event queue, a
canvas/bitmap, a scene representation, a DOM sub-tree, and so on... Although these various parts are related to one
another, they often operate independently and can fall out of sync with one another. In other words, it is easy to
accidentally commit a change that breaks something like canvas-rendering without breaking the API state or event
dispatching. Therefore testing these large, expensive parts in parallel is valuable.

# 6. Typing

Using TypeScript assertions like `as` or the non-null assertion `!` is permitted (within reason), but using the `Caster`
utility is preferable when applicable. Where practical, assumptions about typing should be verified.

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
