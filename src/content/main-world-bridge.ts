/**
 * Main world bridge for framework detection.
 * This script runs in the page's JS context (world: "MAIN" in manifest)
 * so it can access React fibers, Vue instances, etc.
 *
 * The isolated world content script communicates by:
 *   1. Setting data attributes on the target element
 *   2. Dispatching a custom event on document.documentElement
 *   3. This listener runs synchronously and writes results as data attributes
 *   4. The isolated world reads the result attributes
 */

(function () {
  var INTERNAL_RE =
    /^(Fragment|Suspense|StrictMode|Provider|Consumer|ForwardRef|Memo|Lazy|Profiler|ErrorBoundary)$/;

  /** UI library internals — skip these to find the user's component */
  var LIBRARY_INTERNAL_RE =
    /^(Mui[A-Z]\w*Root|Mui[A-Z]\w*Base|Styled\(?\w*\)?|Styled\w+|Emotion\w+|Base[A-Z]\w+|Chakra\w+Factory|_c\d*|Transition|Slot|Primitive|ThemeProvider|CssBaseline)/;

  /** Extract component name from a fiber, handling memo/forwardRef wrappers */
  function getComponentName(fiber: any): string | null {
    var type = fiber.type;
    if (!type) return null;

    // Direct function component or class component
    if (typeof type === "function") {
      return type.displayName || type.name || null;
    }

    // forwardRef: { $$typeof: Symbol(react.forward_ref), render: fn }
    if (type.$$typeof) {
      // Check displayName on the wrapper first
      if (type.displayName) return type.displayName;

      var sym = String(type.$$typeof);

      // forwardRef
      if (sym.includes("forward_ref") && type.render) {
        return type.render.displayName || type.render.name || null;
      }

      // memo: { $$typeof: Symbol(react.memo), type: fn | object }
      if (sym.includes("memo") && type.type) {
        if (type.type.displayName) return type.type.displayName;
        if (typeof type.type === "function") {
          return type.type.displayName || type.type.name || null;
        }
        // memo(forwardRef(...))
        if (type.type.render) {
          return type.type.render.displayName || type.type.render.name || null;
        }
      }
    }

    return null;
  }

  /** Check if a fiber represents a user component (not a host element, React internal, or library internal) */
  function isUserComponent(fiber: any): boolean {
    var name = getComponentName(fiber);
    return !!name && !INTERNAL_RE.test(name) && !LIBRARY_INTERNAL_RE.test(name);
  }

  /**
   * Props that are standard HTML/DOM attributes or accessibility-only —
   * not useful for visual design. Filter these out of the component props panel.
   */
  var NON_VISUAL_PROPS = new Set([
    // React internals / DOM plumbing
    "children", "key", "ref", "dangerouslySetInnerHTML",
    // HTML attributes forwarded to DOM (not visual)
    "id", "role", "tabIndex", "tabindex", "title", "lang", "dir",
    "htmlFor", "name", "type", "value", "defaultValue", "defaultChecked",
    "checked", "disabled", "readOnly", "required", "autoFocus", "autoComplete",
    "placeholder", "form", "action", "method", "target", "rel", "href",
    "src", "alt", "loading", "decoding", "crossOrigin",
    "download", "media", "scope", "colSpan", "rowSpan", "wrap",
    "autoPlay", "controls", "loop", "muted", "preload",
    "sandbox", "allow", "allowFullScreen", "frameBorder",
    "contentEditable", "spellCheck", "draggable", "hidden",
    "inputMode", "enterKeyHint", "is", "slot", "part",
    "suppressContentEditableWarning", "suppressHydrationWarning",
  ]);

  /** Prop name patterns that are never visually relevant */
  function isNonVisualProp(name: string): boolean {
    if (NON_VISUAL_PROPS.has(name)) return true;
    // aria-*, data-*, on* (event handlers already filtered by type, but just in case)
    if (name.startsWith("aria-") || name.startsWith("data-") || name.startsWith("on")) return true;
    return false;
  }

  /**
   * `el.__reactFiber$…` keeps pointing at the fiber made at mount, so after an
   * update it (and its parents) may be the outgoing copy with old props. Walk
   * down from the root's committed tree along the same path.
   */
  function currentFiber(fiber: any): any {
    var path: any[] = [];
    for (var f = fiber; f; f = f.return) path.push(f);
    var top = path.pop();
    var node = top && top.stateNode && top.stateNode.current;
    if (!node) return fiber;
    while (path.length) {
      var want = path.pop();
      var child = node.child;
      while (child && child !== want && child !== want.alternate) child = child.sibling;
      if (!child) return fiber;
      node = child;
    }
    return node;
  }

  /** Extract props from a fiber's memoizedProps, keeping only visually relevant ones */
  function extractProps(fiber: any): Array<{ name: string; value: any; type: string }> {
    var props: Array<{ name: string; value: any; type: string }> = [];
    if (!fiber.memoizedProps) return props;

    var entries = Object.entries(fiber.memoizedProps);
    for (var i = 0; i < entries.length; i++) {
      var pkey = entries[i][0];
      var pval = entries[i][1];
      if (isNonVisualProp(pkey)) continue;
      if (pval === null || pval === undefined) {
        props.push({ name: pkey, value: null, type: "null" });
      } else if (typeof pval === "string") {
        props.push({ name: pkey, value: pval, type: "string" });
      } else if (typeof pval === "number") {
        props.push({ name: pkey, value: pval, type: "number" });
      } else if (typeof pval === "boolean") {
        props.push({ name: pkey, value: pval, type: "boolean" });
      }
    }
    return props;
  }

  /** Try to extract enum values for string props from propTypes or sibling instances */
  function extractEnumValues(fiber: any): Record<string, string[]> {
    var enums: Record<string, string[]> = {};
    var type = fiber.type;
    // Unwrap memo/forwardRef to get the actual component type
    if (type && type.type) type = type.type;
    if (type && type.render) type = type.render;

    // Check propTypes for oneOf validators
    if (type && type.propTypes) {
      var ptEntries = Object.entries(type.propTypes);
      for (var i = 0; i < ptEntries.length; i++) {
        var ptName = ptEntries[i][0] as string;
        var ptValidator = ptEntries[i][1] as any;
        // React PropTypes.oneOf stores values in the validator function
        if (ptValidator && ptValidator._values) {
          enums[ptName] = ptValidator._values.filter(function(v: any) {
            return typeof v === "string" || typeof v === "number";
          }).map(String);
        }
      }
    }

    // Scan sibling instances: find other fibers with the same component type
    // by walking up to the parent and checking children
    try {
      var componentType = fiber.type;
      var parent = fiber.return;
      if (parent) {
        var siblingValues: Record<string, Set<string>> = {};
        // Walk siblings at the same level
        var child = parent.child;
        var visited = 0;
        while (child && visited < 50) {
          if (child.type === componentType && child.memoizedProps) {
            var sEntries = Object.entries(child.memoizedProps);
            for (var si = 0; si < sEntries.length; si++) {
              var sk = sEntries[si][0] as string;
              var sv = sEntries[si][1];
              if (typeof sv === "string" && sk !== "children" && sk !== "key" && sk !== "className") {
                if (!siblingValues[sk]) siblingValues[sk] = new Set();
                siblingValues[sk].add(sv);
              }
            }
          }
          child = child.sibling;
          visited++;
        }
        // Add sibling-observed values to enums (merge with propTypes)
        var svEntries = Object.entries(siblingValues);
        for (var svi = 0; svi < svEntries.length; svi++) {
          var svName = svEntries[svi][0] as string;
          var svSet = svEntries[svi][1] as Set<string>;
          if (svSet.size > 1) { // Only if there are multiple observed values
            var existing = enums[svName] || [];
            svSet.forEach(function(v) {
              if (existing.indexOf(v) === -1) existing.push(v);
            });
            enums[svName] = existing;
          }
        }
      }
    } catch (e) { /* */ }

    return enums;
  }

  function stackOf(fiber: any): string {
    return String(fiber._debugStack.stack || fiber._debugStack);
  }

  /** Angular and Astro, in development builds. */
  function detectOther(el: Element, result: any) {
    var ng = (window as any).ng;
    if (ng && typeof ng.getOwningComponent === "function") {
      try {
        var c = ng.getComponent(el) || ng.getOwningComponent(el);
        for (var i = 0; c && i < 30; i++) {
          var name = c.constructor && c.constructor.name;
          // Dev bundles prefix class names with an underscore.
          if (name) result.componentHierarchy.push(String(name).replace(/^_/, ""));
          c = ng.getOwningComponent(c);
        }
        if (result.componentHierarchy.length) { result.framework = "angular"; result.componentName = result.componentHierarchy[0]; }
      } catch (e) { /* not an Angular element */ }
    }
    var astro = !result.framework && el.closest("[data-astro-source-file]");
    if (astro) {
      result.framework = "astro";
      var m = String(astro.getAttribute("data-astro-source-file")).match(/([^\\/]+)\.\w+$/);
      if (m) { result.componentName = m[1]; result.componentHierarchy = [m[1]]; }
    }
  }

  /** Places written into the HTML by Astro, Angular and common inspector plugins. */
  function sourceFromAttributes(el: Element, result: any) {
    var host = el.closest("[data-astro-source-file],[data-ng-source-location],[data-v-inspector],[data-inspector-relative-path],[data-source-loc]");
    if (!host) return;
    var file = host.getAttribute("data-astro-source-file") || host.getAttribute("data-inspector-relative-path");
    var line = host.getAttribute("data-astro-source-loc") || host.getAttribute("data-inspector-line");
    if (!file) {
      // "src/App.vue:12:3" or Angular's "src/app.html@o:10,l:12,c:3"
      var at = host.getAttribute("data-v-inspector") || host.getAttribute("data-source-loc") || host.getAttribute("data-ng-source-location") || "";
      var m = at.match(/^(.+?)(?:@o:\d+,l:(\d+),c:\d+|:(\d+)(?::\d+)?)$/);
      if (!m) return;
      file = m[1]; line = m[2] || m[3];
    }
    result.sourceFile = file;
    result.sourceLine = parseInt(line || "", 10) || null;
  }

  // --- Detect & extract component info ---
  document.documentElement.addEventListener("__pd-detect", function () {
    var el = document.querySelector("[data-pd-detect]");
    if (!el) return;

    var result = {
      framework: null as string | null,
      componentName: null as string | null,
      componentHierarchy: [] as string[],
      sourceFile: null as string | null,
      sourceLine: null as number | null,
      sourceStack: null as string | null,
      callSiteFile: null as string | null,
      callSiteLine: null as number | null,
      callSiteStack: null as string | null,
      props: [] as Array<{
        name: string;
        value: string | number | boolean | null;
        type: string;
      }>,
      enumValues: {} as Record<string, string[]>,
    };

    var keys = Object.keys(el);
    var isReact = keys.some(function (k) {
      return (
        k.startsWith("__reactFiber$") ||
        k.startsWith("__reactInternalInstance$")
      );
    });
    var isVue3 = "__vueParentComponent" in el;
    var isVue2 = "__vue__" in el;
    var isSvelte = "__svelte_meta" in el;

    if (isReact) {
      result.framework = "react";
      var fiberKey = keys.find(function (k) {
        return (
          k.startsWith("__reactFiber$") ||
          k.startsWith("__reactInternalInstance$")
        );
      });
      if (fiberKey) {
        var fiber = currentFiber((el as any)[fiberKey]);
        // React 18 and older: where this element's own JSX was written.
        if (fiber && fiber._debugSource) {
          result.sourceFile = fiber._debugSource.fileName || null;
          result.sourceLine = fiber._debugSource.lineNumber || null;
        }
        // React 19: `_debugSource` is gone. Each fiber instead keeps the stack
        // captured where its JSX was written; the host fiber's own stack is
        // the most exact location for this element.
        if (fiber && fiber._debugStack) {
          result.sourceStack = stackOf(fiber);
        }
        var current = fiber ? fiber.return : null;
        var foundFirst = false;
        while (current) {
          if (isUserComponent(current)) {
            var name = getComponentName(current)!;
            result.componentHierarchy.push(name);
            if (!foundFirst) {
              foundFirst = true;
              result.componentName = name;
              // Where the component is used, which is often the better
              // place to edit than its own markup.
              if (current._debugSource) {
                result.callSiteFile = current._debugSource.fileName || null;
                result.callSiteLine = current._debugSource.lineNumber || null;
                if (!result.sourceFile) {
                  result.sourceFile = result.callSiteFile;
                  result.sourceLine = result.callSiteLine;
                }
              }
              if (current._debugStack) {
                result.callSiteStack = stackOf(current);
                if (!result.sourceStack) result.sourceStack = result.callSiteStack;
              }
              // Props
              result.props = extractProps(current);
              // Enum values
              result.enumValues = extractEnumValues(current);
            }
          }
          current = current.return;
        }
        // Server Components have no client fiber, but React 19 dev builds
        // record them as owners: { name, owner, ... }.
        var owner = fiber && fiber._debugOwner;
        while (owner) {
          var ownerName = typeof owner.name === "string" ? owner.name : getComponentName(owner);
          if (ownerName && result.componentHierarchy.indexOf(ownerName) === -1 && !INTERNAL_RE.test(ownerName)) {
            result.componentHierarchy.push(ownerName);
            if (!result.componentName) result.componentName = ownerName;
          }
          owner = owner._debugOwner || owner.owner;
        }
      }
    } else if (isVue3) {
      result.framework = "vue";
      try {
        var inst = (el as any).__vueParentComponent;
        var foundVue = false;
        while (inst) {
          var vname =
            (inst.type && (inst.type.name || inst.type.__name)) || null;
          if (vname) {
            result.componentHierarchy.push(vname);
            if (!foundVue) {
              foundVue = true;
              result.componentName = vname;
              result.sourceFile =
                (inst.type && inst.type.__file) || null;
              var vueProps = inst.props;
              if (vueProps) {
                var vpEntries = Object.entries(vueProps);
                for (var vi = 0; vi < vpEntries.length; vi++) {
                  var vpKey = vpEntries[vi][0];
                  var vpVal = vpEntries[vi][1];
                  if (isNonVisualProp(vpKey)) continue;
                  if (vpVal === null || vpVal === undefined) {
                    result.props.push({ name: vpKey, value: null, type: "null" });
                  } else if (typeof vpVal === "string") {
                    result.props.push({ name: vpKey, value: vpVal, type: "string" });
                  } else if (typeof vpVal === "number") {
                    result.props.push({ name: vpKey, value: vpVal, type: "number" });
                  } else if (typeof vpVal === "boolean") {
                    result.props.push({ name: vpKey, value: vpVal, type: "boolean" });
                  }
                }
              }
              // Try to extract Vue prop validators for enum values
              if (inst.type && inst.type.props) {
                var vueEnums: Record<string, string[]> = {};
                var vtpEntries = Object.entries(inst.type.props);
                for (var vti = 0; vti < vtpEntries.length; vti++) {
                  var vtpName = vtpEntries[vti][0] as string;
                  var vtpDef = vtpEntries[vti][1] as any;
                  if (vtpDef && vtpDef.validator && vtpDef.validator._values) {
                    vueEnums[vtpName] = vtpDef.validator._values.map(String);
                  }
                }
                result.enumValues = vueEnums;
              }
            }
          }
          inst = inst.parent;
        }
      } catch (e) {
        /* cross-origin */
      }
    } else if (isVue2) {
      result.framework = "vue";
      try {
        var v2 = (el as any).__vue__;
        var foundV2 = false;
        while (v2) {
          var v2name =
            (v2.$options &&
              (v2.$options.name || v2.$options._componentTag)) ||
            null;
          if (v2name) {
            result.componentHierarchy.push(v2name);
            if (!foundV2) {
              foundV2 = true;
              result.componentName = v2name;
              result.sourceFile =
                (v2.$options && v2.$options.__file) || null;
              var v2Props = v2.$props || v2._props;
              if (v2Props) {
                var v2pEntries = Object.entries(v2Props);
                for (var v2i = 0; v2i < v2pEntries.length; v2i++) {
                  var v2pKey = v2pEntries[v2i][0];
                  var v2pVal = v2pEntries[v2i][1];
                  if (isNonVisualProp(v2pKey)) continue;
                  if (v2pVal === null || v2pVal === undefined) {
                    result.props.push({ name: v2pKey, value: null, type: "null" });
                  } else if (typeof v2pVal === "string") {
                    result.props.push({ name: v2pKey, value: v2pVal, type: "string" });
                  } else if (typeof v2pVal === "number") {
                    result.props.push({ name: v2pKey, value: v2pVal, type: "number" });
                  } else if (typeof v2pVal === "boolean") {
                    result.props.push({ name: v2pKey, value: v2pVal, type: "boolean" });
                  }
                }
              }
            }
          }
          v2 = v2.$parent;
        }
      } catch (e) {
        /* cross-origin */
      }
    } else if (isSvelte) {
      result.framework = "svelte";
      try {
        var meta = (el as any).__svelte_meta;
        if (meta && meta.loc) {
          result.sourceFile = meta.loc.file || null;
          result.sourceLine = meta.loc.line || null;
        }
        if (result.sourceFile) {
          var m = result.sourceFile.match(/([^\\/]+)\.svelte$/);
          if (m) {
            result.componentName = m[1];
            result.componentHierarchy = [m[1]];
          }
        }
        // Svelte 5 dev builds chain the enclosing components and blocks.
        for (var p5 = meta && meta.parent; p5; p5 = p5.parent) {
          var pm = p5.file && String(p5.file).match(/([^\\/]+)\.svelte$/);
          if (pm && result.componentHierarchy.indexOf(pm[1]) === -1) result.componentHierarchy.push(pm[1]);
        }
        var svelteComp = (el as any).__svelte_component || (el as any).__s;
        if (svelteComp && svelteComp.$$) {
          var svelteProps = svelteComp.$$.props;
          var svelteCtxArr = svelteComp.$$.ctx;
          if (svelteProps && svelteCtxArr) {
            var spEntries = Object.entries(svelteProps);
            for (var si = 0; si < spEntries.length; si++) {
              var spName = spEntries[si][0] as string;
              var spIdx = spEntries[si][1] as number;
              var spVal = svelteCtxArr[spIdx];
              if (isNonVisualProp(spName)) continue;
              if (spVal === null || spVal === undefined) {
                result.props.push({ name: spName, value: null, type: "null" });
              } else if (typeof spVal === "string") {
                result.props.push({ name: spName, value: spVal, type: "string" });
              } else if (typeof spVal === "number") {
                result.props.push({ name: spName, value: spVal, type: "number" });
              } else if (typeof spVal === "boolean") {
                result.props.push({ name: spName, value: spVal, type: "boolean" });
              }
            }
          }
        }
      } catch (e) {
        /* */
      }
    }

    if (!result.framework) detectOther(el, result);
    if (!result.sourceFile) sourceFromAttributes(el, result);
    el.setAttribute("data-pd-detect-result", JSON.stringify(result));
  });

  // --- Apply prop change ---
  document.documentElement.addEventListener(
    "__pd-apply-prop",
    function () {
      var el = document.querySelector("[data-pd-apply]");
      if (!el) return;

      var framework = el.getAttribute("data-pd-apply-framework") || "react";
      var componentName = el.getAttribute("data-pd-apply-component");
      var propName = el.getAttribute("data-pd-apply-prop");
      var propValueStr = el.getAttribute("data-pd-apply-value");
      var ok = false;
      try {
        if (componentName && propName && propValueStr !== null) {
          var propValue = JSON.parse(propValueStr);
          if (framework === "react") {
            ok = applyReactPropInMain(el, componentName, propName, propValue);
          } else if (framework === "vue") {
            ok = applyVuePropInMain(el, propName, propValue);
          } else if (framework === "svelte") {
            ok = applySveltePropInMain(el, propName, propValue);
          }
        }
      } catch (e) {
        ok = false;
      }
      el.setAttribute("data-pd-apply-result", ok ? "1" : "0");
    },
  );

  function applyReactPropInMain(el: Element, componentName: string, propName: string, propValue: any): boolean {
    var keys = Object.keys(el);
    var fiberKey = keys.find(function (k) {
      return (
        k.startsWith("__reactFiber$") ||
        k.startsWith("__reactInternalInstance$")
      );
    });
    if (!fiberKey) return false;
    var fiber = currentFiber((el as any)[fiberKey]);

    // Find the target component fiber
    var current = fiber ? fiber.return : null;
    while (current) {
      var name = getComponentName(current);
      if (name && !INTERNAL_RE.test(name) && name === componentName) break;
      current = current.return;
    }
    if (!current) return false;

    // Strategy 1: the DevTools hook (React DevTools, or ours from react-hook.ts).
    // It copies the props itself, so nothing may be changed before this.
    var hook = (window as any).__REACT_DEVTOOLS_GLOBAL_HOOK__;
    var renderers: any[] = [];
    if (hook && hook.renderers) {
      renderers = typeof hook.renderers.values === "function"
        ? Array.from(hook.renderers.values())
        : Object.values(hook.renderers);
    }
    for (var i = 0; i < renderers.length; i++) {
      if (!renderers[i] || typeof renderers[i].overrideProps !== "function") continue;
      try {
        renderers[i].overrideProps(current, [propName], propValue);
        return true;
      } catch (e) {
        /* another renderer may own this fiber */
      }
    }

    // Without it, give this component a new props object and re-render only it:
    // an ancestor re-render would pass the old JSX props straight back.
    // memoizedProps stays, so React sees that the props changed.
    var other = current.alternate;
    var before = current.pendingProps;
    var otherBefore = other && other.pendingProps;
    var next = Object.assign({}, current.memoizedProps);
    next[propName] = propValue;
    current.pendingProps = next;
    if (other) other.pendingProps = next;

    try {
      if (current.stateNode && typeof current.stateNode.forceUpdate === "function") {
        current.stateNode.forceUpdate();
        return true;
      }
      for (var h = current.memoizedState; h; h = h.next) {
        if (!h.queue || !h.queue.dispatch || !isStateSetter(h.queue)) continue;
        // React drops an unchanged state without rendering unless the fiber
        // already has work, so mark it (2 is the sync lane).
        current.lanes |= 2;
        h.queue.dispatch(function (prev: any) { return prev; });
        return true;
      }
    } catch (e) {
      /* */
    }
    current.pendingProps = before;
    if (other) other.pendingProps = otherBefore;
    return false;
  }

  /** useState, not useReducer: a reducer would get our updater as its action. */
  function isStateSetter(queue: any): boolean {
    var r = queue.lastRenderedReducer;
    return !!r && (r.name === "basicStateReducer" || /^.{0,80}typeof \w+\s*===?\s*["']function["']\s*\?/.test(String(r)));
  }

  function applyVuePropInMain(el: Element, propName: string, propValue: any): boolean {
    var vue3Inst = (el as any).__vueParentComponent;
    if (vue3Inst) {
      try {
        var found = false;
        if (vue3Inst.props && propName in vue3Inst.props) {
          vue3Inst.props[propName] = propValue;
          found = true;
        }
        if (vue3Inst.setupState && propName in vue3Inst.setupState) {
          vue3Inst.setupState[propName] = propValue;
          found = true;
        }
        if (vue3Inst.update && typeof vue3Inst.update === "function") {
          vue3Inst.update();
        } else if (vue3Inst.proxy && vue3Inst.proxy.$forceUpdate) {
          vue3Inst.proxy.$forceUpdate();
        }
        return found;
      } catch (e) {
        return false;
      }
    }

    var vue2Inst = (el as any).__vue__;
    if (vue2Inst) {
      try {
        var target = vue2Inst.$props && propName in vue2Inst.$props
          ? vue2Inst.$props
          : vue2Inst._props && propName in vue2Inst._props ? vue2Inst._props : null;
        if (!target) return false;
        if (vue2Inst.$set) {
          vue2Inst.$set(target, propName, propValue);
        } else {
          target[propName] = propValue;
        }
        vue2Inst.$forceUpdate();
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  function applySveltePropInMain(el: Element, propName: string, propValue: any): boolean {
    var svelteComp = (el as any).__svelte_component || (el as any).__s;
    if (svelteComp && typeof svelteComp.$set === "function") {
      try {
        var update: Record<string, any> = {};
        update[propName] = propValue;
        svelteComp.$set(update);
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }
})();
