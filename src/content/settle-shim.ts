import { installReactHook } from "./install-react-hook";

/**
 * Runs in the page's own world, only in tabs Chromo manages, before the page's
 * scripts. Chrome does not run animation frames or intersection observers in
 * hidden tabs, so scroll reveals and scripted fades would be captured while
 * still invisible. While the tab is hidden this runs a bounded burst of frames
 * on a virtual clock and reports observed elements as visible once. A visible
 * tab uses the browser's own behavior.
 */
(function () {
  var w = window as any;
  if (w.__pdSettle) return;
  w.__pdSettle = true;
  // Hidden managed tabs also need React's renderer captured. This script is
  // registered by host, so it can also run in the user's own visible tabs,
  // where a hook of ours would shut out the real React DevTools.
  if (document.hidden) installReactHook();

  var nativeRaf = window.requestAnimationFrame.bind(window);
  var nativeCancel = window.cancelAnimationFrame.bind(window);
  var queue = new Map<number, FrameRequestCallback>();
  var seq = 1_000_000_000;
  var budget = 240;
  var clock = 0;
  var pumping = false;
  var channel = new MessageChannel();

  function pump() {
    if (pumping || !queue.size || budget <= 0 || !document.hidden) return;
    pumping = true;
    channel.port2.postMessage(0);
  }
  channel.port1.onmessage = function () {
    pumping = false;
    if (!document.hidden) return flushToNative();
    if (budget <= 0) return;
    budget--;
    clock = Math.max(clock + 16.7, performance.now());
    var batch = Array.from(queue.values());
    queue.clear();
    for (var i = 0; i < batch.length; i++) {
      try { batch[i](clock); } catch (e) { setTimeout(function () { throw e; }); }
    }
    pump();
  };
  function flushToNative() {
    var batch = Array.from(queue.values());
    queue.clear();
    batch.forEach(function (cb) { nativeRaf(cb); });
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) flushToNative(); });

  window.requestAnimationFrame = function (cb: FrameRequestCallback) {
    if (!document.hidden) return nativeRaf(cb);
    var id = ++seq;
    queue.set(id, cb);
    pump();
    return id;
  };
  window.cancelAnimationFrame = function (id: number) {
    if (!queue.delete(id)) nativeCancel(id);
  };

  var Native = window.IntersectionObserver;
  if (Native) {
    var live = new Set<any>();
    var Shim = class extends Native {
      __cb: IntersectionObserverCallback;
      __targets = new Set<Element>();
      constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(cb, options);
        this.__cb = cb;
        live.add(this);
      }
      observe(el: Element) { this.__targets.add(el); super.observe(el); }
      unobserve(el: Element) { this.__targets.delete(el); super.unobserve(el); }
      disconnect() { this.__targets.clear(); live.delete(this); super.disconnect(); }
    };
    Object.defineProperty(Shim, "name", { value: "IntersectionObserver" });
    window.IntersectionObserver = Shim as any;
    var seen = new WeakMap<any, WeakSet<Element>>();
    var reveal = function () {
      live.forEach(function (o) {
        var done = seen.get(o) || new WeakSet<Element>();
        seen.set(o, done);
        var entries: any[] = [];
        o.__targets.forEach(function (el: Element) {
          // Once each: a "load more" marker must not keep loading forever.
          if (done.has(el) || !el.isConnected) return;
          done.add(el);
          var rect = el.getBoundingClientRect();
          entries.push({ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: rect, intersectionRect: rect, rootBounds: null, time: performance.now() });
        });
        if (entries.length) { try { o.__cb.call(o, entries, o); } catch (e) { setTimeout(function () { throw e; }); } }
      });
    };
  }

  document.addEventListener("__pd-settle", function () {
    if (!document.hidden) return;
    budget = 240;
    if (reveal) reveal();
    pump();
  });
})();
