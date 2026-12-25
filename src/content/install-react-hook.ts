/**
 * A minimal React DevTools hook for the page's own world. React hands its
 * renderer (with `overrideProps`, in development builds) only to a hook that
 * already exists when it loads. A real React DevTools hook is left alone.
 */
export function installReactHook(): void {
  var w = window as any;
  if (w.__REACT_DEVTOOLS_GLOBAL_HOOK__) return;
  var n = 0;
  var renderers = new Map<number, unknown>();
  w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: renderers,
    __chromoHook: true,
    inject: function (internals: unknown) {
      var id = ++n;
      renderers.set(id, internals);
      return id;
    },
    onCommitFiberRoot: function () {},
    onCommitFiberUnmount: function () {},
    checkDCE: function () {},
  };
}
