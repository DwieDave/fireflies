// @fireflies/scratch's AutosaveFx: saving as it's typed, on Effect. The wait
// is a fiber sleeping on the caller's clock (here the TestClock, moved by
// the test), restarted by every change; flush writes now; a change during a
// write writes once more after it; a failed write is the error state.
import { test, expect } from "bun:test";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { AUTOSAVE, AutosaveFx } from "@fireflies/scratch";

/** A save that records each write (its time) and can be made to fail or to take a while. */
function saver() {
  const writes: number[] = [];
  const states: string[] = [];
  const how = { fail: false, takes: 0 };
  const save = new AutosaveFx({
    write: Effect.gen(function* () {
      if (how.takes > 0) yield* Effect.sleep(how.takes);
      writes.push(Date.now());
      if (how.fail) return yield* Effect.fail("disk full");
    }),
    onState: (s) => states.push(s),
  });
  return { save, writes, states, how };
}

/** Moves the clock and lets what woke up run. */
const after = (ms: number) => Effect.andThen(TestClock.adjust(ms), Effect.repeat(Effect.yieldNow, { times: 10 }));

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.provide(effect, TestClock.layer()));

test("a change writes the delay after the last one; each change restarts the wait", () => run(Effect.gen(function* () {
  const { save, writes, states } = saver();
  yield* save.touch;
  expect(save.state).toBe("pending");
  yield* after(AUTOSAVE - 1);
  expect(writes.length).toBe(0);
  yield* save.touch; // typed again: the wait starts over
  yield* after(AUTOSAVE - 1);
  expect(writes.length).toBe(0);
  yield* after(1);
  expect(writes.length).toBe(1);
  expect(save.state).toBe("saved");
  expect(save.at).toBe(2 * AUTOSAVE - 1);
  expect(states).toEqual(["pending", "saving", "saved"]);
})));

test("flush writes at once what waits, and nothing when nothing does", () => run(Effect.gen(function* () {
  const { save, writes } = saver();
  yield* save.flush;
  expect(writes.length).toBe(0);
  yield* save.touch;
  yield* save.flush;
  expect(writes.length).toBe(1);
  expect(save.state).toBe("saved");
  // The wait it cut short doesn't write again.
  yield* after(AUTOSAVE * 2);
  expect(writes.length).toBe(1);
})));

test("a failed write is the error state; the next change tries again", () => run(Effect.gen(function* () {
  const { save, writes, how } = saver();
  how.fail = true;
  yield* save.touch;
  yield* after(AUTOSAVE);
  expect(save.state).toBe("error");
  how.fail = false;
  yield* save.touch;
  yield* after(AUTOSAVE);
  expect(writes.length).toBe(2);
  expect(save.state).toBe("saved");
})));

test("typed while it writes: pending after the write (a saved note would let the disk win), then written again", () => run(Effect.gen(function* () {
  const { save, writes, how } = saver();
  how.takes = 300;
  yield* save.touch;
  yield* after(AUTOSAVE + 100); // writing now
  expect(save.state).toBe("saving");
  yield* save.touch;
  yield* after(200); // the write ends; the new wait is still on
  expect(writes.length).toBe(1);
  expect(save.state).toBe("pending");
  yield* after(AUTOSAVE + 300);
  expect(writes.length).toBe(2);
  expect(save.state).toBe("saved");
})));

test("flush during a write waits for it (and for the one more a change asked for)", () => run(Effect.gen(function* () {
  const { save, writes, how } = saver();
  how.takes = 300;
  yield* save.touch;
  yield* after(AUTOSAVE + 100);
  const flushing = yield* Effect.forkChild(save.flush);
  yield* after(100);
  expect(flushing.pollUnsafe()).toBeUndefined();
  yield* after(100);
  yield* Fiber.join(flushing);
  expect(writes.length).toBe(1);
  expect(save.state).toBe("saved");
})));
