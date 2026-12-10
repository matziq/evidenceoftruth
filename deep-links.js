/*
 * Evidence of Truth shared deep links.
 * Load synchronously in <head> (with deep-links.css) so pages can configure it from inline scripts.
 *
 *   EOTDeepLinks.assignIds(elements, { prefix, text })   stable, unique ids from content
 *   EOTDeepLinks.addLinkButton(target, { host, label, where })   accessible copy/share button
 *   EOTDeepLinks.configure({ resolve, reveal, offset, manageHash })
 *   EOTDeepLinks.refresh()   re-run hash handling after a page renders content
 *   EOTDeepLinks.urlFor(id) / go(id)
 */
(() => {
  "use strict";
  if (window.EOTDeepLinks) return;

  const resolvers = [];
  const revealers = [];
  const options = { offset: null, manageHash: true };
  let pendingId = null;
  let observer = null;
  let observerTimer = 0;
  let lastHandled = { hash: null, at: 0 };
  let userScrolled = false;

  const slugify = (text) => {
    const slug = String(text ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['\u2018\u2019]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return slug.slice(0, 72).replace(/-+$/, "") || "section";
  };

  function uniqueId(base) {
    let id = base;
    let n = 2;
    while (document.getElementById(id)) id = `${base}-${n++}`;
    return id;
  }

  function assignIds(elements, { prefix = "", text } = {}) {
    const list = Array.from(elements || []);
    for (const el of list) {
      if (el.id) continue;
      const source = typeof text === "function" ? text(el) : el.textContent;
      el.id = uniqueId(`${prefix}${slugify(source)}`);
    }
    return list;
  }

  function currentHashId() {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) return "";
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  function urlFor(id) {
    const url = new URL(location.href);
    url.hash = id ? id.split("/").map(encodeURIComponent).join("/") : "";
    return url.href;
  }

  function findTarget(id) {
    if (!id) return null;
    let el = document.getElementById(id);
    if (el) return el;
    for (const resolve of resolvers) {
      try {
        el = resolve(id);
      } catch (error) {
        console.error(error);
      }
      if (el) return typeof el === "string" ? document.getElementById(el) : el;
    }
    return null;
  }

  function revealAncestors(el) {
    for (const reveal of revealers) {
      try {
        reveal(el);
      } catch (error) {
        console.error(error);
      }
    }
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      if (node.tagName === "DETAILS" && !node.open) node.open = true;
      if (node.getAttribute("role") === "tabpanel" && node.id && (node.hidden || node.getAttribute("aria-hidden") === "true")) {
        const tab = document.querySelector(`[role="tab"][aria-controls="${CSS.escape(node.id)}"]`);
        if (tab) tab.click();
      }
    }
  }

  function stickyOffset() {
    if (typeof options.offset === "number") return options.offset;
    if (typeof options.offset === "function") return options.offset();
    // Sample the top of the viewport for fixed/sticky bars (stacked bars are found on later passes).
    let bottom = 0;
    for (let pass = 0; pass < 4; pass++) {
      let next = bottom;
      for (const x of [12, innerWidth / 2, innerWidth - 12]) {
        for (const hit of document.elementsFromPoint(x, bottom + 1)) {
          for (let node = hit; node && node !== document.body; node = node.parentElement) {
            const pos = getComputedStyle(node).position;
            if (pos !== "fixed" && pos !== "sticky") continue;
            const rect = node.getBoundingClientRect();
            if (rect.top <= bottom + 1 && rect.height < innerHeight * 0.4) next = Math.max(next, rect.bottom);
          }
        }
      }
      if (next <= bottom) break;
      bottom = next;
    }
    return bottom;
  }

  function position(el) {
    if (!el.isConnected) return;
    el.style.scrollMarginTop = `${Math.round(stickyOffset() + 12)}px`;
    el.scrollIntoView({ block: "start", inline: "nearest", behavior: "auto" });
  }

  function highlight(el) {
    document.querySelectorAll(".eot-target").forEach((node) => node.classList.remove("eot-target"));
    el.classList.add("eot-target");
    window.setTimeout(() => el.classList.remove("eot-target"), 2600);
  }

  function show(el, { focus = true } = {}) {
    revealAncestors(el);
    userScrolled = false;
    position(el);
    if (focus) {
      if (!el.matches("a[href],button,input,select,textarea,summary,[tabindex]")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }
    highlight(el);
    // Late layout shifts (fonts, images, async rendering) can move the target; settle it again.
    for (const delay of [120, 450, 1000]) {
      window.setTimeout(() => {
        if (!userScrolled) position(el);
      }, delay);
    }
  }

  function stopWaiting() {
    pendingId = null;
    observer?.disconnect();
    observer = null;
    window.clearTimeout(observerTimer);
  }

  function waitFor(id) {
    pendingId = id;
    if (observer) return;
    observer = new MutationObserver(() => {
      if (!pendingId) return;
      const el = findTarget(pendingId);
      if (el) {
        stopWaiting();
        show(el);
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    observerTimer = window.setTimeout(stopWaiting, 10000);
  }

  function handleHash({ force = false } = {}) {
    if (!options.manageHash) return false;
    const id = currentHashId();
    const now = Date.now();
    if (!force && lastHandled.hash === location.hash && now - lastHandled.at < 60) return false;
    lastHandled = { hash: location.hash, at: now };
    stopWaiting();
    if (!id) return false;
    const el = findTarget(id);
    if (el) {
      show(el);
      return true;
    }
    waitFor(id);
    return false;
  }

  function go(id, { replace = false } = {}) {
    const url = urlFor(id);
    if (replace) history.replaceState(history.state, "", url);
    else history.pushState(history.state, "", url);
    handleHash({ force: true });
  }

  const LINK_ICON =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>';

  let liveRegion = null;
  let toastTimer = 0;
  function announce(message) {
    if (!liveRegion) {
      liveRegion = document.createElement("div");
      liveRegion.className = "eot-link-toast";
      liveRegion.setAttribute("role", "status");
      liveRegion.setAttribute("aria-live", "polite");
      document.body.append(liveRegion);
    }
    liveRegion.textContent = message;
    liveRegion.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => liveRegion.classList.remove("is-visible"), 2400);
  }

  async function copyLink(id, title, explicitUrl) {
    const url = explicitUrl || urlFor(id);
    try {
      await navigator.clipboard.writeText(url);
      announce("Link copied to clipboard");
      return true;
    } catch {
      if (navigator.share) {
        try {
          await navigator.share({ title: title || document.title, url });
          return true;
        } catch (error) {
          if (error?.name === "AbortError") return false;
        }
      }
      window.prompt("Copy this link:", url);
      return false;
    }
  }

  function labelFor(target) {
    const heading = target.matches("h1,h2,h3,h4,h5,h6,summary") ? target : target.querySelector("h1,h2,h3,h4,h5,h6,summary");
    return (heading || target).textContent.replace(/\s+/g, " ").trim().slice(0, 120);
  }

  function addLinkButton(target, { host, label, where = "append", className = "", url } = {}) {
    if (!target?.id) throw new Error("EOTDeepLinks.addLinkButton needs a target with an id");
    const parent = host || target;
    const existing = parent.querySelector(`:scope > .eot-link-btn[data-eot-for="${CSS.escape(target.id)}"]`);
    if (existing) return existing;
    const name = label || labelFor(target);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `eot-link-btn ${className}`.trim();
    button.dataset.eotFor = target.id;
    button.setAttribute("aria-label", `Copy link to ${name}`);
    button.title = "Copy link to this section";
    button.innerHTML = LINK_ICON;
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const ok = await copyLink(target.id, name, typeof url === "function" ? url() : url);
      if (ok) {
        button.classList.add("is-copied");
        window.setTimeout(() => button.classList.remove("is-copied"), 1600);
      }
    });
    if (where === "prepend") parent.prepend(button);
    else if (where === "after") parent.after(button);
    else if (where === "before") parent.before(button);
    else parent.append(button);
    return button;
  }

  function configure(config = {}) {
    if (config.resolve) resolvers.push(config.resolve);
    if (config.reveal) revealers.push(config.reveal);
    if ("offset" in config) options.offset = config.offset;
    if ("manageHash" in config) options.manageHash = config.manageHash;
  }

  function refresh() {
    return handleHash({ force: true });
  }

  window.addEventListener("hashchange", () => handleHash());
  window.addEventListener("popstate", () => handleHash());
  window.addEventListener("wheel", () => (userScrolled = true), { passive: true });
  window.addEventListener("touchmove", () => (userScrolled = true), { passive: true });
  window.addEventListener("keydown", (event) => {
    if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(event.key)) userScrolled = true;
  });
  const start = () => handleHash({ force: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => requestAnimationFrame(start));
  else requestAnimationFrame(start);
  window.addEventListener("load", () => {
    const el = findTarget(currentHashId());
    if (el && !userScrolled && options.manageHash) position(el);
  });

  window.EOTDeepLinks = { slugify, assignIds, addLinkButton, configure, refresh, urlFor, go, show, copyLink, currentHashId };
})();
