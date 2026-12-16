(function (root) {
  "use strict";
  const INTERVAL_MS = 10 * 60 * 1000;
  function bucketAt(time = Date.now()) {
    return Math.floor(time / INTERVAL_MS);
  }
  function shuffleAt(items, time = Date.now()) {
    // A shared time bucket keeps refreshes and the main/catalog pages consistent.
    let state = 2166136261;
    const key = `${bucketAt(time)}:${items.map((item) => item.id).join(",")}`;
    for (let index = 0; index < key.length; index += 1) {
      state = Math.imul(state ^ key.charCodeAt(index), 16777619) >>> 0;
    }
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ (state >>> 15), state | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    const result = [...items];
    for (let index = result.length - 1; index > 0; index -= 1) {
      const target = Math.floor(random() * (index + 1));
      [result[index], result[target]] = [result[target], result[index]];
    }
    return result;
  }
  function delayUntilNext(time = Date.now()) {
    return INTERVAL_MS - (time % INTERVAL_MS) + 25;
  }
  root.OncodeProgramRotation = Object.freeze({ INTERVAL_MS, bucketAt, shuffleAt, delayUntilNext });
})(globalThis);
