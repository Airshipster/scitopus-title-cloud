import { createLayouts, applyPackedLayouts, chooseOverviewEdges, cloudDepthFactor, overviewGlowFactor, initialSphereOrientation, rotateSphere, transformSphere } from "./layouts.mjs";

const $ = selector => document.querySelector(selector);

const canvas = $("#sky");

const ctx = canvas.getContext("2d");

const number = value => new Intl.NumberFormat("ru-RU").format(value || 0);

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[char]));

const norm = value => String(value || "").toLocaleLowerCase("ru").replace(/ё/g, "е").trim();

const colors = [ "#56c8ff", "#81e8aa", "#ffb768", "#b68cf3", "#ff9bd5", "#80b7ff", "#b49af2", "#ed7fc8", "#80e1dc", "#ff927d", "#ffd173", "#84c9ff", "#d5a3fa", "#c4e885", "#a3c8f9" ];

const shortNames = {
    "Астрономия и космонавтика": "Космос",
    "Биология и медицина": "Биология и медицина",
    "История и археология": "История и археология",
    "Критическое мышление": "Критическое мышление",
    "Лектории и подкасты": "Лектории и подкасты",
    "Музеи и планетарии": "Музеи и планетарии",
    "Научные институты и курсы": "Институты и курсы",
    "Общенаучные и познавательные каналы": "Общенаучные",
    "Переводы и озвучка": "Переводы",
    "ТВ и Документалистика": "Документалистика",
    "Технологии": "Технологии",
    "Физика": "Физика",
    "Футурология и иммортализм": "Футурология",
    "Химия": "Химия",
    TED: "TED"
};

const kindNames = {
    video: "ссылка на видео",
    channel: "ссылка на канал",
    "handle-link": "ссылка на @канал",
    handle: "упоминание @канала",
    title: "упоминание в названии",
    other: "упоминание"
};

const displayDate = value => /^\d{4}-\d{2}-\d{2}/.test(value || "") ? value.slice(0, 10).split("-").reverse().join(".") : "не указана";

const state = {
    data: null,
    byId: new Map,
    adj: new Map,
    categories: new Set,
    visible: [],
    rankedVisible: [],
    visibleIds: new Set,
    visibleCategory: new Map,
    overviewEdges: [],
    links: "all",
    mode: "topics",
    layout: "cloud",
    layoutGroups: null,
    selected: 0,
    selectedAuthor: "",
    authorFilter: null,
    topicPage: null,
    authorPage: null,
    network: null,
    networkCamera: null,
    videos: [],
    nextOffset: 0,
    hasMore: false,
    loading: false,
    request: 0,
    searchRequest: 0,
    searchTimer: 0,
    projected: new Map,
    groupLabels: [],
    rings: [],
    hover: "",
    hoverGroup: "",
    zoom: 1,
    cloudReferenceZoom: 1.25,
    yaw: .1,
    pitch: .08,
    sphereOrientation: initialSphereOrientation(),
    panX: 0,
    panY: 0,
    pointers: new Map,
    gesture: null,
    moved: false,
    frame: 0,
    width: 0,
    height: 0,
    dpr: 1,
    sprites: new Map,
    minCount: 1,
    maxCount: 1,
    autoRotate: false,
    rotationManual: false,
    spinTimestamp: 0,
    categoryCounts: null,
    settingsOpen: false,
    initialFrameDrawn: false
};

const storageKey = "scitopus-topic-cloud-v1";

let space = null;

let viewFlight = 0;

let toolbarObserver = null;

let reducedMotion = null, projectionCache = null, hitGrid = null, hitGridSource = null;

const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';

const topicPosition = topic => topic._positions[state.layout];

const groupPosition = category => state.layoutGroups[state.layout]?.[category];

const spherePoint = [ 0, 0, 0 ];

function labelFontSize(count, minCount, maxCount) {
    const span = maxCount - minCount, ratio = span > 0 ? Math.max(0, Math.min(1, (count - minCount) / span)) : 0;
    return Math.round((12 + 24 * ratio) * 100) / 100;
}

function categoryColor(category) {
    const i = state.data.categories.indexOf(category);
    return i < 0 ? "#b5c1cf" : colors[i % colors.length];
}

function rgba(hex, alpha) {
    const h = hex.replace("#", "");
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${alpha})`;
}

function saveSettings() {
    try {
        sessionStorage.setItem(storageKey, JSON.stringify({
            categories: [ ...state.categories ],
            links: state.links,
            layout: state.layout,
            settingsOpen: state.settingsOpen
        }));
    } catch {}
}

function loadSettings() {
    try {
        const x = JSON.parse(sessionStorage.getItem(storageKey) || "null");
        if (!x) return;
        if (Array.isArray(x.categories)) state.categories = new Set(x.categories.filter(c => state.data.categories.includes(c)));
        if ([ "all", "selected", "none" ].includes(x.links)) state.links = x.links;
        if ([ "cloud", "galaxy", "sphere" ].includes(x.layout)) state.layout = x.layout;
        if (typeof x.settingsOpen === "boolean") state.settingsOpen = x.settingsOpen;
    } catch {}
}

function loadLayoutFromUrl() {
    const value = new URL(location.href).searchParams.get("view");
    if ([ "cloud", "galaxy", "sphere" ].includes(value)) state.layout = value;
}

function saveLayoutToUrl() {
    const url = new URL(location.href);
    url.searchParams.set("view", state.layout);
    history.replaceState(history.state, "", url);
}

function schedule() {
    if (!state.frame) state.frame = requestAnimationFrame(draw);
}

function canAutoRotate() {
    return state.autoRotate && state.mode === "topics" && !document.hidden && (!reducedMotion?.matches || state.rotationManual);
}

function updateRotationControl() {
    const button = $("#rotate-toggle");
    if (!button) return;
    const active = canAutoRotate();
    button.disabled = state.mode !== "topics";
    button.setAttribute("aria-pressed", String(active));
    button.title = active ? "Остановить вращение" : "Включить вращение";
    button.setAttribute("aria-label", button.title);
}

function startRotation(manual = false) {
    state.autoRotate = state.mode === "topics";
    state.rotationManual = manual;
    state.spinTimestamp = 0;
    if (state.autoRotate) {
        state.hover = "";
        state.hoverGroup = "";
        $("#tooltip").hidden = true;
    }
    updateRotationControl();
    if (canAutoRotate()) schedule();
}

function startSphereRotation() {
    if (state.layout === "sphere" && state.mode === "topics" && !state.selected && !state.selectedAuthor) startRotation(); else updateRotationControl();
}

function stopSphereRotation(refresh = false) {
    if (!state.autoRotate) {
        updateRotationControl();
        return false;
    }
    state.autoRotate = false;
    state.rotationManual = false;
    state.spinTimestamp = 0;
    updateRotationControl();
    if (refresh && state.data && state.width && state.height) {
        if (state.frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(state.frame);
        state.frame = 0;
        draw();
    }
    return true;
}

function setupMotionPreferences() {
    reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)") || null;
    const changed = () => {
        state.spinTimestamp = 0;
        updateRotationControl();
        if (document.hidden) {
            if (state.frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(state.frame);
            state.frame = 0;
            return;
        }
        schedule();
    };
    document.addEventListener("visibilitychange", changed);
    reducedMotion?.addEventListener?.("change", changed);
}

function refreshOverview() {
    state.overviewEdges = chooseOverviewEdges(state.data.edges, state.visibleIds);
}

function positionPanels() {
    const bottom = $(".map-toolbar")?.getBoundingClientRect().bottom;
    if (Number.isFinite(bottom)) document.documentElement?.style?.setProperty("--map-toolbar-bottom", `${Math.ceil(bottom)}px`);
}

function resize() {
    const r = canvas.getBoundingClientRect();
    state.width = r.width;
    state.height = r.height;
    state.dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(r.width * state.dpr));
    canvas.height = Math.max(1, Math.round(r.height * state.dpr));
    positionPanels();
    schedule();
}

function project(pos, result = {}) {
    if (space && state.mode === "topics") return space.project(pos, state, result);
    const sphere = state.layout === "sphere", sphereTopics = state.mode === "topics" && sphere;
    let x, y, z;
    if (sphereTopics) [x, y, z] = transformSphere(state.sphereOrientation, pos, spherePoint); else {
        const [x0, y0, depth] = pos, z0 = depth * (state.mode === "topics" ? cloudDepthFactor(state.layout, state.zoom) : 1), cy = Math.cos(state.yaw), sy = Math.sin(state.yaw), cx = Math.cos(state.pitch), sx = Math.sin(state.pitch);
        x = x0 * cy + z0 * sy;
        const z1 = z0 * cy - x0 * sy;
        y = y0 * cx - z1 * sx;
        z = y0 * sx + z1 * cx;
    }
    const perspective = 2.8 / (2.8 - z), base = (sphere ? Math.min(state.width, state.height) * .39 : Math.min(state.width * .43, state.height * .64)) * state.zoom;
    result.x = state.width * .5 + state.panX + x * (sphere ? 1 : 1.2) * base * perspective;
    result.y = state.height * .5 + state.panY - y * (sphere ? 1 : .66) * base * perspective;
    result.z = z;
    result.perspective = perspective;
    result.behind = false;
    result.back = sphereTopics && state.zoom < 2.6 && z < -.1;
    return result;
}

function sprite(color) {
    if (state.sprites.has(color)) return state.sprites.get(color);
    const image = document.createElement("canvas");
    image.width = image.height = 32;
    const c = image.getContext("2d"), g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(.1, color);
    g.addColorStop(.25, rgba(color, .75));
    g.addColorStop(.53, rgba(color, .12));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    state.sprites.set(color, image);
    return image;
}

function refreshVisible() {
    state.visible = [];
    state.visibleIds = new Set;
    state.visibleCategory.clear();
    state.projected.clear();
    state.rings = [];
    projectionCache = null;
    hitGrid = null;
    for (const topic of state.data.topics) {
        let best = "", count = 0;
        for (const [category, n] of Object.entries(topic.categoryCounts || {})) if (state.categories.has(category) && n > count) {
            best = category;
            count = n;
        }
        if (!count) continue;
        topic._color = categoryColor(best);
        topic._colorCategory = best;
        state.visible.push(topic);
        state.visibleIds.add(topic.id);
        state.visibleCategory.set(topic.id, best);
    }
    refreshOverview();
    state.rankedVisible = state.visible.slice().sort((a, b) => b.count - a.count);
    $("#stats").textContent = `${number(state.visible.length)} названий · ${number(state.data.meta.coveredVideos)} видео в индексе`;
}

function topicColor(topic) {
    return topic._color || categoryColor(topic.category);
}

function draw(timestamp) {
    state.frame = 0;
    if (!state.data || !state.width || !state.height) return;
    try {
        const spinning = canAutoRotate() && Number.isFinite(timestamp);
        if (spinning) {
            const elapsed = state.spinTimestamp ? timestamp - state.spinTimestamp : 0;
            if (state.spinTimestamp && elapsed < 1e3 / 30) {
                schedule();
                return;
            }
            state.spinTimestamp = timestamp;
            if (elapsed > 0) {
                const step = Math.min(elapsed, 100);
                if (state.layout === "sphere") state.sphereOrientation = rotateSphere(state.sphereOrientation, step * .025, 0); else state.yaw = (state.yaw + step * 125e-6) % (2 * Math.PI);
            }
        }
        const w = state.width, h = state.height;
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (space && state.mode === "topics") {
            try {
                space.render(state);
            } catch (error) {
                console.warn("WebGL rendering failed; using the 2D fallback.", error);
                space.hide();
                space = null;
            }
        }
        if (!space || state.mode !== "topics") {
            space?.hide();
            const bg = ctx.createRadialGradient(w * .53, h * .48, 0, w * .52, h * .5, Math.max(w, h) * .7);
            bg.addColorStop(0, "#171327");
            bg.addColorStop(.48, "#0e0c1a");
            bg.addColorStop(1, "#06050e");
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, h);
        }
        state.groupLabels = [];
        if (state.mode === "network") {
            state.projected.clear();
            projectionCache = null;
            hitGrid = null;
            drawNetwork();
        } else drawTopics(spinning);
        $("#zoom-label").textContent = `${displayZoom()}%`;
        if (!state.initialFrameDrawn) {
            state.initialFrameDrawn = true;
            $("#load-status").hidden = true;
        }
        if (spinning) schedule();
    } catch (error) {
        state.autoRotate = false;
        state.spinTimestamp = 0;
        if (!state.initialFrameDrawn) showLoadError(error); else console.error("Не удалось отобразить карту:", error);
    }
}

function drawTopics(spinning = false) {
    const w = state.width, h = state.height;
    if (spinning && space && state.zoom <= 1.35 && !state.selected && !state.hover) {
        state.projected.clear();
        projectionCache = null;
        hitGrid = null;
        state.rings = [];
        drawTopicLabels();
        return;
    }
    const camera = [ state.layout, state.zoom, state.yaw, state.pitch, state.panX, state.panY, w, h, ...state.sphereOrientation ];
    let onscreen;
    if (projectionCache && projectionCache.visible === state.visible && projectionCache.projected === state.projected && projectionCache.space === space && camera.every((value, i) => value === projectionCache.camera[i])) {
        onscreen = projectionCache.onscreen;
    } else {
        state.projected.clear();
        hitGrid = null;
        onscreen = [];
        const candidates = space?.visibleTopics?.(state) || state.visible;
        if (space?.projectTopics) onscreen = space.projectTopics(candidates, state); else for (const topic of candidates) {
            topic._ringRadius = 0;
            const p = project(topicPosition(topic), topic._projected);
            state.projected.set(topic._key, p);
            if (!p.behind && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) onscreen.push(topic);
        }
        const rankedOnscreen = space && state.zoom > 1.35 && onscreen.length < state.visible.length * .65 ? onscreen.slice().sort((a, b) => b.count - a.count) : null;
        projectionCache = {
            visible: state.visible,
            projected: state.projected,
            space: space,
            camera: camera,
            onscreen: onscreen,
            rankedOnscreen: rankedOnscreen
        };
    }
    if (space) {
        const highlighted = new Set([ state.selected, state.hover.startsWith("t:") ? Number(state.hover.slice(2)) : 0 ]);
        for (const id of highlighted) {
            const topic = state.byId.get(id), p = topic ? state.projected.get(topic._key) : null;
            if (!topic || !state.visibleIds.has(id) || !p || p.behind) continue;
            ctx.strokeStyle = rgba(topicColor(topic), .9);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
            ctx.stroke();
        }
        drawCloseRings(onscreen);
        drawTopicLabels(projectionCache.rankedOnscreen || state.rankedVisible);
        return;
    }
    const glowRadius = Math.min(w, h) * .18 * Math.min(state.zoom, 2.2);
    for (const category of state.data.categories) {
        if (!state.categories.has(category) || !groupPosition(category)) continue;
        const p = project(groupPosition(category)), g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowRadius);
        g.addColorStop(0, rgba(categoryColor(category), .11 * overviewGlowFactor(state.zoom)));
        g.addColorStop(1, rgba(categoryColor(category), 0));
        ctx.fillStyle = g;
        ctx.fillRect(p.x - glowRadius, p.y - glowRadius, glowRadius * 2, glowRadius * 2);
    }
    if (state.links !== "none") {
        const batches = new Map;
        for (const [a, b] of state.links === "all" ? state.overviewEdges : []) {
            if (a === state.selected || b === state.selected) continue;
            const p = state.byId.get(a)?._projected, q = state.byId.get(b)?._projected;
            if (!p || !q) continue;
            const length = Math.hypot(p.x - q.x, p.y - q.y), shortSide = Math.min(w, h), start = shortSide * .22, end = shortSide * .6;
            const strength = length <= start ? 3 : length < (start + end) / 2 ? 2 : length < end ? 1 : 0, color = topicColor(state.byId.get(a)), key = `${color}:${strength}`;
            if (!batches.has(key)) batches.set(key, {
                color: color,
                strength: strength,
                segments: []
            });
            batches.get(key).segments.push([ p, q ]);
        }
        ctx.lineWidth = .55;
        for (const {color: color, strength: strength, segments: segments} of batches.values()) {
            ctx.strokeStyle = rgba(color, [ .03, .06, .095, .14 ][strength] * Math.sqrt(overviewGlowFactor(state.zoom)));
            ctx.beginPath();
            for (const [p, q] of segments) {
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(q.x, q.y);
            }
            ctx.stroke();
        }
        if (state.selected && state.links !== "none") {
            ctx.lineWidth = 1;
            ctx.strokeStyle = rgba(topicColor(state.byId.get(state.selected)), .6);
            ctx.beginPath();
            for (const next of state.adj.get(state.selected) || []) {
                const p = state.byId.get(state.selected)?._projected, q = state.visibleIds.has(next.id) ? state.byId.get(next.id)?._projected : null;
                if (p && q) {
                    ctx.moveTo(p.x, p.y);
                    ctx.lineTo(q.x, q.y);
                }
            }
            ctx.stroke();
        }
    }
    const related = new Set((state.adj.get(state.selected) || []).map(x => x.id));
    for (const topic of state.visible) {
        const p = topic._projected;
        if (!p || p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) continue;
        const chosen = topic.id === state.selected, hover = state.hover === `t:${topic.id}`;
        const prominence = topic._prominence ?? Math.log1p(topic.count) / Math.log1p(state.maxCount);
        const size = (3.2 + 9.5 * Math.pow(prominence, 2.5)) * Math.min(3, .88 + state.zoom * .12) * (chosen || hover ? 1.7 : 1);
        ctx.globalAlpha = (state.selected && !chosen && !related.has(topic.id) ? .46 : state.hoverGroup === topic._colorCategory ? 1 : .94) * (p.back ? .34 : 1) * overviewGlowFactor(state.zoom);
        ctx.drawImage(sprite(topicColor(topic)), p.x - size / 2, p.y - size / 2, size, size);
        ctx.globalAlpha = 1;
        if (chosen || hover) {
            ctx.strokeStyle = rgba(topicColor(topic), .9);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, size * .37, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
    drawCloseRings(onscreen);
    drawTopicLabels();
}

function drawCloseRings(onscreen) {
    state.rings = [];
    if (state.layout === "sphere" || state.zoom < 1.8 || !onscreen.length || onscreen.length > 1500) return;
    const density = Math.max(0, 1 - onscreen.length / 1500), close = Math.max(0, Math.min(1, (100 - onscreen.length) / 60));
    const fade = Math.min(1, Math.max(0, (state.zoom - 1.8) / 3)) * Math.min(1, (1500 - onscreen.length) / 250) * (.08 + .27 * density * density + .25 * close);
    const scale = Math.max(.38, Math.min(1.25, Math.min(state.width, state.height) / 900));
    const batches = new Map;
    for (const topic of onscreen) {
        if (state.rings.length >= 1e3) break;
        const p = topic._projected, prominence = topic._prominence ?? Math.log1p(topic.count) / Math.log1p(state.maxCount);
        const radius = Math.min(145, (1.7 + 3.4 * Math.pow(prominence, 1.6)) * state.zoom * scale);
        if (radius < 2.5) continue;
        topic._ringRadius = radius;
        const color = topicColor(topic);
        if (!batches.has(color)) batches.set(color, []);
        batches.get(color).push({
            x: p.x,
            y: p.y,
            radius: radius
        });
        state.rings.push({
            key: topic._key,
            x: p.x,
            y: p.y,
            radius: radius
        });
    }
    ctx.lineWidth = 1;
    for (const [color, rings] of batches) {
        ctx.beginPath();
        for (const ring of rings) {
            ctx.moveTo(ring.x + ring.radius, ring.y);
            ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
        }
        ctx.fillStyle = rgba(color, fade * .045);
        ctx.fill();
        ctx.strokeStyle = rgba(color, fade);
        ctx.stroke();
    }
}

function drawTopicLabels(ranked = state.rankedVisible) {
    const used = [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#080b13";
    ctx.shadowBlur = 7;
    if (state.zoom < 1.9) {
        for (const category of state.data.categories) {
            if (!state.categories.has(category) || !groupPosition(category)) continue;
            const p = project(groupPosition(category)), label = shortNames[category] || category;
            if (p.behind || p.back) continue;
            ctx.font = `600 ${state.width < 600 ? 14 : 20}px system-ui,sans-serif`;
            const width = ctx.measureText(label).width + 10;
            const offsets = state.layout === "sphere" ? [ [ 0, -11 ], [ 0, -38 ], [ 0, 16 ], [ 0, -65 ], [ 0, 43 ], [ -width * .55, -24 ], [ width * .55, -24 ], [ -width * .55, 8 ], [ width * .55, 8 ] ] : [ [ 0, -11 ] ];
            const placed = offsets.map(([x, y]) => ({
                x: p.x + x,
                y: p.y + y
            })).find(point => point.x >= width / 2 && point.x <= state.width - width / 2 && point.y >= 78 && point.y <= state.height - 42 && !used.some(r => Math.abs(r.x - point.x) < (r.w + width) / 2 && Math.abs(r.y - point.y) < 25));
            if (!placed) continue;
            used.push({
                x: placed.x,
                y: placed.y,
                w: width,
                h: 25
            });
            state.groupLabels.push({
                category: category,
                x: placed.x,
                y: placed.y,
                width: width
            });
            if (state.layout === "sphere" && Math.hypot(placed.x - p.x, placed.y - p.y) > 24) {
                ctx.strokeStyle = rgba(categoryColor(category), .38);
                ctx.lineWidth = .7;
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(placed.x, placed.y);
                ctx.stroke();
            }
            ctx.shadowColor = rgba(categoryColor(category), .75);
            ctx.shadowBlur = 12;
            ctx.fillStyle = "#f5f3ff";
            ctx.fillText(label, placed.x, placed.y);
            ctx.shadowColor = "#080b13";
            ctx.shadowBlur = 7;
        }
    }
    if (state.zoom > 1.35 || state.selected || state.hover) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.9)";
        ctx.shadowBlur = 6;
        ctx.strokeStyle = "rgba(5,7,15,.88)";
        ctx.lineWidth = 2.5;
        ctx.lineJoin = "round";
        const highlighted = [ state.byId.get(state.selected), state.hover.startsWith("t:") ? state.byId.get(Number(state.hover.slice(2))) : null ].filter(Boolean);
        const list = [ ...highlighted, ...ranked ], seen = new Set;
        let drawn = 0, currentFont = "";
        const showAllSphereLabels = state.layout === "sphere" && state.zoom >= 40;
        for (const topic of list) {
            if (seen.has(topic.id)) continue;
            seen.add(topic.id);
            const chosen = topic.id === state.selected || state.hover === `t:${topic.id}`;
            if (state.zoom <= 1.35 && !chosen) continue;
            if (!chosen && !showAllSphereLabels && drawn >= 150) break;
            const p = state.projected.get(topic._key || `t:${topic.id}`);
            if (!p || p.behind || !showAllSphereLabels && p.back || p.x < 0 || p.x > state.width || p.y < 78 || p.y > state.height - 38) continue;
            const importance = topic._prominence ?? Math.log1p(topic.count) / Math.log1p(state.maxCount), fontSize = labelFontSize(topic.count, state.minCount, state.maxCount);
            const bold = chosen || importance > .72, font = `${bold ? "600" : "400"} ${fontSize}px system-ui,sans-serif`;
            if (font !== currentFont) {
                ctx.font = font;
                currentFont = font;
            }
            const cacheKey = bold ? "_labelWidthBold" : "_labelWidthNormal";
            if (typeof topic[cacheKey] !== "number") topic[cacheKey] = ctx.measureText(topic.label).width;
            const maxWidth = Math.max(1, state.width - 24), width = Math.min(maxWidth, topic[cacheKey] + 8), height = Math.max(19, fontSize + 4);
            const startY = topic._ringRadius >= 20 ? p.y : p.y - 12;
            const overlaps = (x, y) => used.some(r => Math.abs(r.x - x) < (r.w + width) / 2 && Math.abs(r.y - y) < ((r.h || 19) + height) / 2);
            let x = p.x, y = startY;
            if (!chosen && overlaps(x, y)) {
                if (!showAllSphereLabels) continue;
                for (let attempt = 1; attempt <= 80; attempt++) {
                    const radius = 16 * Math.sqrt(attempt), angle = attempt * 2.399963229728653;
                    const candidateX = p.x + Math.cos(angle) * radius, candidateY = startY + Math.sin(angle) * radius;
                    if (candidateX - width / 2 < 4 || candidateX + width / 2 > state.width - 4 || candidateY - height / 2 < 78 || candidateY + height / 2 > state.height - 38 || overlaps(candidateX, candidateY)) continue;
                    x = candidateX;
                    y = candidateY;
                    break;
                }
            }
            if (showAllSphereLabels && Math.hypot(x - p.x, y - startY) > 4) {
                const oldStroke = ctx.strokeStyle, oldWidth = ctx.lineWidth;
                ctx.strokeStyle = rgba(topicColor(topic), .48);
                ctx.lineWidth = .75;
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(x, y);
                ctx.stroke();
                ctx.strokeStyle = oldStroke;
                ctx.lineWidth = oldWidth;
            }
            used.push({
                x: x,
                y: y,
                w: width,
                h: height
            });
            drawn++;
            ctx.fillStyle = topicColor(topic);
            ctx.strokeText(topic.label, x, y, maxWidth);
            ctx.shadowColor = rgba(topicColor(topic), .6);
            ctx.shadowBlur = 5;
            ctx.fillText(topic.label, x, y, maxWidth);
            ctx.shadowColor = "rgba(0,0,0,.9)";
            ctx.shadowBlur = 6;
        }
        ctx.restore();
    }
    ctx.shadowBlur = 0;
}

function drawNetwork() {
    if (!state.network) return;
    const network = state.network;
    for (const node of network.nodes) state.projected.set(node.key, project(node.position));
    for (const edge of network.edges) {
        const a = state.projected.get(edge.from), b = state.projected.get(edge.to);
        if (!a || !b) continue;
        ctx.strokeStyle = edge.kind === "mention" ? "rgba(239,175,115,.46)" : "rgba(164,224,240,.55)";
        ctx.lineWidth = edge.kind === "mention" ? .9 : 1.1;
        ctx.setLineDash(edge.kind === "mention" ? [ 4, 4 ] : []);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const node of network.nodes) {
        const p = state.projected.get(node.key), hover = state.hover === node.key;
        const color = categoryColor(node.category), size = node.type === "author" ? 30 : 17;
        ctx.globalAlpha = .96;
        ctx.drawImage(sprite(color), p.x - size / 2, p.y - size / 2, size, size);
        if (node.type === "author" || hover) {
            ctx.strokeStyle = rgba(color, .8);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, node.type === "author" ? 8 : 6, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
    const labels = [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#080b13";
    ctx.shadowBlur = 7;
    for (const node of network.nodes.filter(x => x.type === "author" || state.hover === x.key)) {
        const p = state.projected.get(node.key);
        ctx.font = `${state.hover === node.key ? "600" : "500"} 11px system-ui,sans-serif`;
        const label = node.label, width = Math.min(160, ctx.measureText(label).width + 8), y = p.y - 17;
        if (state.hover !== node.key && labels.some(r => Math.abs(r.x - p.x) < (r.w + width) / 2 && Math.abs(r.y - y) < 17)) continue;
        labels.push({
            x: p.x,
            y: y,
            w: width
        });
        ctx.fillStyle = rgba(categoryColor(node.category), .95);
        ctx.fillText(label, p.x, y, 160);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
}

function updateAllCategoriesButton() {
    const checkbox = $("#all-categories"), all = state.categories.size === state.data.categories.length, none = state.categories.size === 0;
    checkbox.checked = all;
    checkbox.indeterminate = !all && !none;
    checkbox.title = all ? "Отключить все категории" : "Включить все категории";
}

function applyCategorySelection(rebuildControls = false) {
    stopSphereRotation();
    saveSettings();
    refreshVisible();
    if (rebuildControls) categoryControls(); else updateAllCategoriesButton();
    if (state.selected && !state.visibleIds.has(state.selected)) closeCard(); else if (state.selected) selectTopic(state.selected, {
        author: state.authorFilter
    });
    schedule();
}

function categoryControls() {
    const list = $("#category-list");
    list.replaceChildren();
    if (!state.categoryCounts) {
        state.categoryCounts = new Map(state.data.categories.map(category => [ category, 0 ]));
        for (const topic of state.data.topics) for (const [category, count] of Object.entries(topic.categoryCounts || {})) if (count && state.categoryCounts.has(category)) state.categoryCounts.set(category, state.categoryCounts.get(category) + 1);
    }
    for (const category of state.data.categories) {
        const count = state.categoryCounts.get(category) || 0;
        const label = document.createElement("label");
        label.style.setProperty("--dot", categoryColor(category));
        label.title = "Двойное нажатие оставит только эту категорию";
        label.innerHTML = `<input type="checkbox" ${state.categories.has(category) ? "checked" : ""}><i></i><span>${esc(category)}</span><small>${number(count)}</small>`;
        label.querySelector("input").addEventListener("change", event => {
            if (event.target.checked) state.categories.add(category); else state.categories.delete(category);
            applyCategorySelection();
        });
        label.addEventListener("dblclick", event => {
            event.preventDefault();
            state.categories = new Set([ category ]);
            applyCategorySelection(true);
        });
        list.append(label);
    }
    updateAllCategoriesButton();
    document.querySelectorAll("[data-links]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.links === state.links)));
    $("#links-explanation").textContent = state.links === "all" ? "Показана сильнейшая связь каждого названия. При выборе точки видны все её связи во включённых категориях." : state.links === "selected" ? "Линии появляются только после выбора точки и показывают её связи." : "Линии между названиями скрыты, даже у выбранной точки. Связи каналов с роликами остаются.";
    document.querySelectorAll("[data-layout]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.layout === state.layout)));
}

function setPanel(panel, open) {
    panel.hidden = !open;
    if (panel.id === "settings") {
        state.settingsOpen = open;
        $("#settings-toggle").setAttribute("aria-expanded", String(open));
        saveSettings();
    }
    document.body?.classList?.toggle("both-panels-open", !$("#settings").hidden && !$("#card").hidden);
}

function categoryQuery() {
    const q = new URLSearchParams;
    if (state.categories.size !== state.data.categories.length) for (const category of state.categories) q.append("category", category);
    if (state.authorFilter) q.set("author", state.authorFilter.id);
    return q;
}

function exitNetwork() {
    if (state.mode !== "network") return;
    state.mode = "topics";
    state.network = null;
    $("#network-back").hidden = true;
    updateRotationControl();
    $("#legend-text").innerHTML = '<span class="legend-star"></span> Цветной огонёк — слово или сочетание из названий <span class="separator">·</span> цвет — категория <span class="size-hint"><span class="separator">·</span> размер — число видео</span>';
    if (state.networkCamera) Object.assign(state, state.networkCamera);
    state.networkCamera = null;
    schedule();
}

function selectTopic(id, {center: center = false, author: author = null} = {}) {
    const topic = state.byId.get(Number(id));
    if (!topic) return;
    stopSphereRotation();
    viewFlight++;
    if (state.mode === "network") exitNetwork();
    if (!state.visibleIds.has(topic.id)) {
        state.categories.add(topic.category);
        categoryControls();
        refreshVisible();
        saveSettings();
    }
    state.selected = topic.id;
    state.selectedAuthor = "";
    state.authorFilter = author;
    state.topicPage = null;
    state.authorPage = null;
    state.videos = [];
    state.nextOffset = 0;
    state.hasMore = false;
    state.loading = false;
    state.request++;
    setPanel($("#card"), true);
    renderTopic();
    loadTopicPage();
    if (center) {
        state.zoom = Math.max(state.zoom, 1.9);
        space?.syncCamera(state);
        const p = project(topicPosition(topic));
        state.panX += state.width * .46 - p.x;
        state.panY += state.height * .48 - p.y;
    }
    const url = new URL(location.href);
    url.searchParams.delete("author");
    url.searchParams.set("topic", topic.id);
    if (author) url.searchParams.set("topicAuthor", author.id); else url.searchParams.delete("topicAuthor");
    history.replaceState({}, "", url);
    schedule();
}

function closeCard() {
    state.selected = 0;
    state.selectedAuthor = "";
    state.authorFilter = null;
    state.request++;
    state.loading = false;
    if (state.mode === "network") exitNetwork();
    setPanel($("#card"), false);
    const url = new URL(location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("author");
    url.searchParams.delete("topicAuthor");
    history.replaceState({}, "", url);
    schedule();
}

async function loadTopicPage() {
    if (!state.selected || state.loading) return;
    const id = state.selected, request = ++state.request, q = categoryQuery();
    q.set("limit", "15");
    q.set("offset", String(state.nextOffset));
    state.loading = true;
    renderTopic();
    try {
        const response = await fetch(`./api/topic/${id}?${q}`, {
            cache: "no-store"
        });
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (state.selected !== id || state.request !== request) return;
        state.topicPage = body;
        if (body.filterAuthor && state.authorFilter?.id === body.filterAuthor.id) state.authorFilter.name = body.filterAuthor.name;
        const seen = new Set(state.videos.map(v => v.id));
        state.videos.push(...body.videos.filter(v => !seen.has(v.id)));
        state.hasMore = body.hasMore;
        state.nextOffset = body.nextOffset;
    } catch {
        if (state.selected === id && state.request === request) {
            state.topicPage = {
                error: "Не удалось загрузить видео."
            };
            state.hasMore = false;
        }
    } finally {
        if (state.selected === id && state.request === request) {
            state.loading = false;
            if (!state.selectedAuthor) renderTopic();
        }
    }
}

function mentionTitle(mention) {
    return (mention.kinds || []).map(kind => kindNames[kind] || kindNames.other).join(", ");
}

function videoMarkup(video) {
    const internal = (video.mentions || []).filter(author => author.listed === true);
    const mentions = internal.length ? `<span class="mention-label">Упомянуты: ${internal.map(a => `<button class="mention-chip" type="button" data-author="${esc(a.id)}" title="${esc(mentionTitle(a))}">${esc(a.name)}</button>`).join(" · ")}</span>` : "";
    const date = video.published ? new Date(video.published).toLocaleDateString("ru-RU") : "";
    const avatar = /^https:\/\//i.test(video.author.avatar || "") ? `<img class="video-author-avatar" loading="lazy" referrerpolicy="no-referrer" src="${esc(video.author.avatar)}" alt="">` : "";
    return `<div class="topic-video"><button class="video-item" type="button" data-video="${esc(video.id)}" title="${esc(video.title)}"><img loading="lazy" src="https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg" alt=""><span><strong>${esc(video.title)}</strong><small>${esc(date)}</small></span></button><button class="video-author" type="button" data-author="${esc(video.author.id)}">${avatar}${esc(video.author.name)}</button>${mentions}</div>`;
}

function renderTopic() {
    const topic = state.byId.get(state.selected);
    if (!topic) return;
    const card = $("#card");
    const page = state.topicPage, total = page?.total ?? topic.count, authors = page?.authorCount ?? topic.authorCount;
    const related = state.authorFilter ? [] : (state.adj.get(topic.id) || []).filter(item => state.visibleIds.has(item.id)).slice(0, 7);
    card.innerHTML = `<div class="topic-heading"><div><span class="eyebrow">СЛОВО ИЛИ СОЧЕТАНИЕ В НАЗВАНИЯХ</span><h2>${esc(topic.label)}</h2></div><button class="close-button" type="button" data-close-card aria-label="Закрыть">${closeIcon}</button></div>\n    <span class="category-label" style="--dot:${topicColor(topic)}"><i></i>${esc(state.visibleCategory.get(topic.id) || topic.category)}</span>\n    ${state.authorFilter ? `<button class="author-filter" type="button" data-clear-author title="Показать все каналы">Канал: ${esc(state.authorFilter.name)} <span aria-hidden="true">×</span></button>` : ""}\n    <div class="topic-meta"><div><b>${number(total)}</b><small>видео</small></div><div><b>${number(authors)}</b><small>каналов опубликовали</small></div></div>\n    <p class="topic-summary">Подобрано по названиям роликов. Возможны пропуски и неточные совпадения.</p>\n    <div class="topic-actions"><button class="topic-action" type="button" data-network ${state.loading && !state.videos.length ? "disabled" : ""}>${state.mode === "network" && state.network ? state.network.hasMore ? "Добавить ещё связи" : "Все связи загружены" : "Показать связи авторов и видео"}</button></div>\n    ${state.mode === "network" && state.network ? `<p class="network-note">На карте ${number(state.network.videos.length)} из ${number(state.network.total)} видео. Сплошная линия — канал опубликовал ролик; пунктир — канал упомянут. Последняя дата упоминаний в исходном снимке: ${displayDate(state.data.meta.graphLastDate)}.</p>` : ""}\n    ${related.length ? `<section class="card-section"><h3>Связанные темы <small>общие видео</small></h3><div class="related-list">${related.map(item => {
        const other = state.byId.get(item.id);
        return `<button class="related-item" data-topic="${other.id}" style="--dot:${topicColor(other)}"><i></i>${esc(other.label)}</button>`;
    }).join("")}</div></section>` : ""}\n    <section class="card-section"><h3>Видео <small>${state.loading ? "Загрузка…" : ""}</small></h3><div class="video-list">${state.videos.map(videoMarkup).join("")}</div>${page?.error ? `<p class="muted">${esc(page.error)}</p>` : ""}${!state.loading && page && !page.error && !state.videos.length ? '<p class="muted">Видео не найдены.</p>' : ""}${state.hasMore ? '<button class="more-videos" type="button" data-more>Показать ещё</button>' : ""}</section>`;
    card.querySelector("[data-close-card]").addEventListener("click", closeCard);
    card.querySelector("[data-clear-author]")?.addEventListener("click", () => selectTopic(topic.id));
    card.querySelector("[data-network]").addEventListener("click", () => openNetwork(state.mode === "network"));
    card.querySelectorAll("[data-topic]").forEach(button => button.addEventListener("click", () => selectTopic(button.dataset.topic, {
        center: true,
        author: state.authorFilter
    })));
    card.querySelectorAll("[data-author]").forEach(button => button.addEventListener("click", () => selectAuthor(button.dataset.author)));
    card.querySelectorAll("[data-video]").forEach(button => button.addEventListener("click", () => openVideo(button.dataset.video)));
    card.querySelector("[data-more]")?.addEventListener("click", loadTopicPage);
}

async function selectAuthor(id) {
    if (!/^UC[\w-]{22}$/.test(id)) return;
    stopSphereRotation();
    const request = ++state.request;
    state.selectedAuthor = id;
    state.loading = true;
    setPanel($("#card"), true);
    $("#card").innerHTML = '<p class="muted">Загружаем канал…</p>';
    try {
        const response = await fetch(`./api/author/${encodeURIComponent(id)}`, {
            cache: "no-store"
        });
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (state.selectedAuthor !== id || state.request !== request) return;
        state.authorPage = body;
        renderAuthor();
        const url = new URL(location.href);
        url.searchParams.set("author", id);
        history.replaceState({}, "", url);
    } catch {
        if (state.selectedAuthor === id && state.request === request) {
            $("#card").innerHTML = '<p class="muted">Не удалось загрузить канал.</p><button class="more-videos" data-close-card>Закрыть</button>';
            $("#card").querySelector("[data-close-card]")?.addEventListener("click", closeCard);
        }
    } finally {
        if (state.selectedAuthor === id && state.request === request) state.loading = false;
    }
}

function renderAuthor() {
    const page = state.authorPage;
    if (!page) return;
    const author = page.author, card = $("#card");
    card.innerHTML = `<div class="card-top"><div class="channel-id">${author.avatar ? `<img class="channel-avatar" src="${esc(author.avatar)}" alt="" referrerpolicy="no-referrer">` : '<span class="channel-avatar"></span>'}<div><h2>${esc(author.name)}</h2><small>${esc(author.category || "Внешние каналы")}</small></div></div><button class="close-button" type="button" data-close-card aria-label="Закрыть">${closeIcon}</button></div>\n    ${state.selected ? '<button class="video-back" type="button" data-back-topic>← К теме</button>' : ""}<p class="topic-summary">Темы роликов канала и роликов, где канал упомянут.</p>\n    <a class="card-link" href="${author.listed ? `https://scitopus.com/channels/${encodeURIComponent(author.id)}` : `https://www.youtube.com/channel/${encodeURIComponent(author.id)}`}" target="_blank" rel="noreferrer">${author.listed ? "Канал в SciTopus" : "Канал на YouTube"}</a>\n    <section class="card-section"><h3>Темы</h3><div class="author-topics">${page.topics.map(topic => `<button type="button" class="author-topic" data-topic="${topic.id}"><strong>${esc(topic.label)}</strong><small>${number(topic.published)} видео канала · ${number(topic.mentioned)} упоминаний канала</small></button>`).join("") || '<p class="muted">Совпадений в текущем индексе нет.</p>'}</div>${page.hasMore ? '<button class="more-videos" type="button" data-more-author>Показать ещё темы</button>' : ""}</section>`;
    card.querySelector("[data-close-card]").addEventListener("click", closeCard);
    card.querySelector("[data-back-topic]")?.addEventListener("click", () => {
        state.selectedAuthor = "";
        state.request++;
        state.loading = false;
        if (!state.topicPage) loadTopicPage(); else renderTopic();
    });
    card.querySelectorAll("[data-topic]").forEach(button => button.addEventListener("click", () => selectTopic(button.dataset.topic, {
        center: true,
        author: author
    })));
    card.querySelector("[data-more-author]")?.addEventListener("click", loadMoreAuthorTopics);
}

async function loadMoreAuthorTopics() {
    const id = state.selectedAuthor, page = state.authorPage;
    if (!id || !page?.hasMore) return;
    const button = $("#card [data-more-author]");
    if (button) {
        button.disabled = true;
        button.textContent = "Загрузка…";
    }
    try {
        const response = await fetch(`./api/author/${encodeURIComponent(id)}?offset=${page.nextOffset}`, {
            cache: "no-store"
        });
        if (!response.ok) throw Error();
        const next = await response.json();
        if (state.selectedAuthor !== id) return;
        page.topics.push(...next.topics);
        page.hasMore = next.hasMore;
        page.nextOffset = next.nextOffset;
        renderAuthor();
    } catch {
        if (button) {
            button.disabled = false;
            button.textContent = "Не удалось загрузить. Повторить";
        }
    }
}

function openVideo(id) {
    const video = state.videos.find(item => item.id === id) || state.network?.videos.find(item => item.id === id);
    if (!video) return;
    const iframe = document.createElement("iframe");
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
    iframe.title = video.title;
    iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    iframe.allowFullscreen = true;
    $("#video-frame").replaceChildren(iframe);
    $("#video-title").textContent = video.title;
    $("#video-channel").innerHTML = `<a class="video-channel" href="${video.author.listed ? `https://scitopus.com/channels/${encodeURIComponent(video.author.id)}` : `https://www.youtube.com/channel/${encodeURIComponent(video.author.id)}`}" target="_blank" rel="noreferrer">${/^https:\/\//i.test(video.author.avatar || "") ? `<img src="${esc(video.author.avatar)}" alt="" referrerpolicy="no-referrer">` : '<span class="video-channel-placeholder" aria-hidden="true"></span>'}<span>${esc(video.author.name)}</span></a>`;
    $("#video-channel").querySelector("img")?.addEventListener("error", event => {
        event.currentTarget.hidden = true;
    }, {
        once: true
    });
    $("#video-dialog").showModal();
}

function buildNetwork(videos) {
    videos = videos.filter(video => video.author?.listed === true).map(video => ({
        ...video,
        mentions: (video.mentions || []).filter(author => author.listed === true)
    }));
    const authorMap = new Map;
    for (const video of videos) {
        for (const author of [ video.author, ...video.mentions ]) {
            if (!authorMap.has(author.id)) authorMap.set(author.id, {
                ...author,
                count: 0
            });
            authorMap.get(author.id).count++;
        }
    }
    const authors = [ ...authorMap.values() ].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ru"));
    const nodes = [], edges = [], positions = new Map;
    authors.forEach((author, index) => {
        const angle = Math.PI * 2 * index / Math.max(1, authors.length) - Math.PI / 2, position = [ Math.cos(angle) * .84, Math.sin(angle) * .78, 0 ];
        positions.set(author.id, position);
        nodes.push({
            key: `a:${author.id}`,
            id: author.id,
            type: "author",
            label: author.name,
            category: author.category,
            position: position
        });
    });
    videos.forEach((video, index) => {
        const linked = [ video.author.id, ...video.mentions.map(m => m.id) ].filter(id => positions.has(id)), base = linked.map(id => positions.get(id));
        const center = base.reduce((out, p) => [ out[0] + p[0] / base.length, out[1] + p[1] / base.length ], [ 0, 0 ]);
        const angle = index * 2.399963, radius = .035 + .16 * Math.sqrt((index + 1) / videos.length);
        const position = [ center[0] * .58 + Math.cos(angle) * radius, center[1] * .58 + Math.sin(angle) * radius, (index % 9 - 4) * .012 ];
        nodes.push({
            key: `v:${video.id}`,
            id: video.id,
            type: "video",
            label: video.title,
            category: video.category,
            position: position
        });
        edges.push({
            from: `a:${video.author.id}`,
            to: `v:${video.id}`,
            kind: "published"
        });
        for (const mention of video.mentions) if (mention.id !== video.author.id) edges.push({
            from: `a:${mention.id}`,
            to: `v:${video.id}`,
            kind: "mention"
        });
    });
    return {
        nodes: nodes,
        edges: edges,
        videos: videos
    };
}

async function openNetwork(append = false) {
    if (!state.selected || append && !state.network?.hasMore) return;
    const id = state.selected, q = categoryQuery();
    q.set("limit", "60");
    q.set("offset", String(append ? state.network.nextOffset : 0));
    const button = $("#card [data-network]");
    if (button) {
        button.disabled = true;
        button.textContent = "Загружаем связи…";
    }
    try {
        const response = await fetch(`./api/topic/${id}?${q}`, {
            cache: "no-store"
        });
        if (!response.ok) throw Error();
        const page = await response.json();
        if (state.selected !== id || append && state.mode !== "network") return;
        const videos = append ? [ ...state.network.videos, ...page.videos ] : page.videos;
        if (!append) {
            state.networkCamera = {
                zoom: state.zoom,
                yaw: state.yaw,
                pitch: state.pitch,
                panX: state.panX,
                panY: state.panY
            };
            state.zoom = 1;
            state.yaw = .1;
            state.pitch = .08;
            state.panX = state.panY = 0;
        }
        state.network = {
            ...buildNetwork(videos),
            total: page.total,
            hasMore: page.hasMore,
            nextOffset: page.nextOffset
        };
        state.mode = "network";
        state.hover = "";
        $("#network-back").hidden = false;
        updateRotationControl();
        $("#legend-text").innerHTML = '<span class="legend-star"></span> Крупная точка — канал · маленькая — видео <span class="size-hint">· сплошная линия — опубликовал · пунктир — упомянут</span>';
        renderTopic();
        schedule();
    } catch {
        if (button) {
            button.disabled = false;
            button.textContent = "Не удалось загрузить связи. Повторить";
        }
    }
}

function searchTokens(value) {
    return (norm(value).match(/[\p{L}\p{N}]+/gu) || []).map(word => /[а-я]/.test(word) && word.length >= 5 ? word.slice(0, word.length - 2) : /[а-я]/.test(word) && word.length === 4 ? word.slice(0, 3) : word);
}

function showSearch() {
    const field = $("#search"), list = $("#search-results"), query = norm(field.value);
    clearTimeout(state.searchTimer);
    const request = ++state.searchRequest;
    if (!query) {
        list.hidden = true;
        field.setAttribute("aria-expanded", "false");
        return;
    }
    const tokens = searchTokens(query);
    const topics = state.rankedAll.filter(topic => topic._searchLabel.includes(query) || tokens.length && tokens.every(token => topic._searchWords.some(word => word.startsWith(token)))).slice(0, 9);
    const render = authors => {
        if (request !== state.searchRequest) return;
        list.innerHTML = (topics.length ? '<li class="search-label">Темы</li>' + topics.map(topic => `<li><button type="button" data-topic="${topic.id}" style="--dot:${topicColor(topic)}"><i></i><span>${esc(topic.label)}<small>${number(topic.count)} видео</small></span></button></li>`).join("") : "") + (authors.length ? '<li class="search-label">Каналы</li>' + authors.map(author => `<li><button type="button" data-author="${esc(author.id)}" style="--dot:${categoryColor(author.category)}"><i></i><span>${esc(author.name)}<small>${esc(author.category)}</small></span></button></li>`).join("") : "") || '<li class="search-empty">Ничего не найдено</li>';
        list.hidden = false;
        field.setAttribute("aria-expanded", "true");
        list.querySelectorAll("[data-topic]").forEach(button => button.addEventListener("click", () => {
            selectTopic(button.dataset.topic, {
                center: true
            });
            closeSearch();
        }));
        list.querySelectorAll("[data-author]").forEach(button => button.addEventListener("click", () => {
            selectAuthor(button.dataset.author);
            closeSearch();
        }));
    };
    render([]);
    state.searchTimer = setTimeout(async () => {
        try {
            const r = await fetch(`./api/authors?q=${encodeURIComponent(query)}`);
            const body = await r.json();
            render(body.authors || []);
        } catch {}
    }, 180);
}

function closeSearch() {
    $("#search-results").hidden = true;
    $("#search").setAttribute("aria-expanded", "false");
    $("#search").value = "";
    state.searchRequest++;
}

function hit(x, y) {
    if (state.mode === "topics" && !state.visible.length) return "";
    if (state.mode === "topics" && !state.projected.size && state.visible.length && state.width && state.height) draw();
    let best = "", distance = state.mode === "network" ? 14 : 10;
    if (state.mode === "topics") {
        const cell = 32;
        if (!hitGrid || hitGridSource !== state.projected) {
            hitGrid = new Map;
            hitGridSource = state.projected;
            for (const [key, p] of state.projected) {
                if (p.behind || p.back || p.x < -10 || p.y < -10 || p.x > state.width + 10 || p.y > state.height + 10) continue;
                const bucket = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
                if (!hitGrid.has(bucket)) hitGrid.set(bucket, []);
                hitGrid.get(bucket).push([ key, p ]);
            }
        }
        const column = Math.floor(x / cell), row = Math.floor(y / cell);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const [key, p] of hitGrid.get(`${column + dx},${row + dy}`) || []) {
            const d = Math.hypot(p.x - x, p.y - y);
            if (d < distance) {
                distance = d;
                best = key;
            }
        }
    } else for (const [key, p] of state.projected) {
        if (p.behind || p.back) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < distance) {
            distance = d;
            best = key;
        }
    }
    if (best || state.mode !== "topics") return best;
    let relative = Infinity;
    for (const ring of state.rings) {
        if (ring.radius < 12) continue;
        const score = Math.hypot(ring.x - x, ring.y - y) / ring.radius;
        if (score < 1 && score < relative) {
            relative = score;
            best = ring.key;
        }
    }
    return best;
}

function hitGroup(x, y) {
    return state.groupLabels.find(group => Math.abs(group.x - x) <= group.width / 2 + 5 && Math.abs(group.y - y) <= 10)?.category || "";
}

function flyTo(target) {
    const token = ++viewFlight, start = {
        zoom: state.zoom,
        panX: state.panX,
        panY: state.panY
    };
    if (!window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        Object.assign(state, target);
        schedule();
        return;
    }
    const begin = performance.now();
    function step(now) {
        if (token !== viewFlight) return;
        const progress = Math.min(1, Math.max(0, (now - begin) / 240)), ease = 1 - Math.pow(1 - progress, 3);
        state.zoom = start.zoom * Math.pow(target.zoom / start.zoom, ease);
        state.panX = start.panX + (target.panX - start.panX) * ease;
        state.panY = start.panY + (target.panY - start.panY) * ease;
        schedule();
        if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
}

function selectGroup(category) {
    if (!groupPosition(category)) return;
    stopSphereRotation();
    if (state.selected || state.selectedAuthor) closeCard();
    const start = {
        zoom: state.zoom,
        panX: state.panX,
        panY: state.panY
    };
    state.zoom = Math.max(2.2, Math.min(5, state.zoom * 2.2));
    space?.syncCamera(state);
    const p = project(groupPosition(category));
    const target = {
        zoom: state.zoom,
        panX: state.panX + state.width * .5 - p.x,
        panY: state.panY + state.height * .5 - p.y
    };
    Object.assign(state, start);
    space?.syncCamera(state);
    flyTo(target);
}

function localPoint(event) {
    const r = canvas.getBoundingClientRect();
    return {
        x: event.clientX - r.left,
        y: event.clientY - r.top
    };
}

function zoomAt(factor, x = state.width / 2, y = state.height / 2) {
    stopSphereRotation();
    viewFlight++;
    const old = state.zoom, next = Math.max(.55, Math.min(60, old * factor)), ratio = next / old;
    state.panX = x - state.width * .5 - (x - state.width * .5 - state.panX) * ratio;
    state.panY = y - state.height * .5 - (y - state.height * .5 - state.panY) * ratio;
    state.zoom = next;
    schedule();
}

function defaultZoom() {
    return state.layout === "sphere" ? 1 : state.width > 0 && state.height > 0 && state.width < state.height ? .9 : 1.25;
}

function displayZoom() {
    const reference = state.mode === "topics" && state.layout === "cloud" ? state.cloudReferenceZoom : 1;
    return Math.round(state.zoom / reference * 100);
}

function home() {
    stopSphereRotation();
    viewFlight++;
    state.zoom = defaultZoom();
    if (state.layout === "cloud") state.cloudReferenceZoom = state.zoom;
    state.panX = state.panY = 0;
    state.yaw = .1;
    state.pitch = .08;
    state.sphereOrientation = initialSphereOrientation();
    schedule();
}

function updateTooltip(event, key, group) {
    const tooltip = $("#tooltip");
    let title = "", subtitle = "";
    if (group) {
        title = group;
        subtitle = "Нажмите, чтобы приблизить эту область";
    } else if (key.startsWith("t:")) {
        const topic = state.byId.get(Number(key.slice(2)));
        if (topic) {
            title = topic.label;
            subtitle = `${number(topic.count)} видео · ${state.visibleCategory.get(topic.id) || topic.category}`;
        }
    } else if (state.mode === "network") {
        const node = state.network?.nodes.find(item => item.key === key);
        if (node) {
            title = node.label;
            subtitle = node.type === "author" ? "Канал" : "Видео";
        }
    }
    if (!title) {
        tooltip.hidden = true;
        return;
    }
    tooltip.innerHTML = `${esc(title)}<small>${esc(subtitle)}</small>`;
    tooltip.hidden = false;
    tooltip.style.left = `${Math.max(4, Math.min(innerWidth - 235, event.clientX + 15))}px`;
    tooltip.style.top = `${Math.max(4, Math.min(innerHeight - 60, event.clientY + 14))}px`;
}

function setupControls() {
    $("#settings-toggle").addEventListener("click", () => {
        stopSphereRotation();
        setPanel($("#settings"), $("#settings").hidden);
    });
    $("#settings-close").addEventListener("click", () => setPanel($("#settings"), false));
    $("#all-categories").addEventListener("change", event => {
        state.categories = event.target.checked ? new Set(state.data.categories) : new Set;
        applyCategorySelection(true);
    });
    document.querySelectorAll("[data-links]").forEach(button => button.addEventListener("click", () => {
        stopSphereRotation();
        state.links = button.dataset.links;
        categoryControls();
        saveSettings();
        schedule();
    }));
    document.querySelectorAll("[data-layout]").forEach(button => button.addEventListener("click", () => {
        if (state.mode === "network") exitNetwork();
        state.layout = button.dataset.layout;
        refreshOverview();
        home();
        categoryControls();
        saveSettings();
        saveLayoutToUrl();
        startSphereRotation();
    }));
    $("#search").addEventListener("input", showSearch);
    $("#search").addEventListener("focus", () => {
        if ($("#search").value.trim()) showSearch();
    });
    $("#search").addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            $("#search-results button")?.click();
        }
        if (event.key === "Escape") closeSearch();
    });
    $("#search-clear").addEventListener("click", () => {
        closeSearch();
        $("#search").focus();
    });
    document.addEventListener("pointerdown", event => {
        if (!event.target.closest(".search-wrap")) {
            $("#search-results").hidden = true;
            $("#search").setAttribute("aria-expanded", "false");
        }
    });
    $("#zoom-in").addEventListener("click", () => zoomAt(1.25));
    $("#zoom-out").addEventListener("click", () => zoomAt(.8));
    $("#home").addEventListener("click", home);
    $("#rotate-toggle").addEventListener("click", () => {
        if (canAutoRotate()) {
            stopSphereRotation();
            schedule();
        } else startRotation(true);
    });
    $("#network-back").addEventListener("click", () => {
        exitNetwork();
        state.selectedAuthor = "";
        renderTopic();
    });
    updateRotationControl();
    $("#sources-open").addEventListener("click", () => $("#sources-dialog").showModal());
    $("#sources-close").addEventListener("click", () => $("#sources-dialog").close());
    $("#video-close").addEventListener("click", () => $("#video-dialog").close());
    $("#video-back").addEventListener("click", () => $("#video-dialog").close());
    $("#video-dialog").addEventListener("close", () => $("#video-frame").replaceChildren());
    for (const dialog of [ $("#sources-dialog"), $("#video-dialog") ]) dialog.addEventListener("click", event => {
        if (event.target === dialog) dialog.close();
    });
    canvas.addEventListener("wheel", event => {
        event.preventDefault();
        const p = localPoint(event);
        let delta = Number(event.deltaY) || 0;
        if (event.deltaMode === 1) delta *= 20; else if (event.deltaMode === 2) delta *= state.height;
        if (!delta) return;
        const strength = event.ctrlKey ? .006 : .0016;
        zoomAt(Math.exp(Math.max(-1, Math.min(1, -delta * strength))), p.x, p.y);
    }, {
        passive: false
    });
    canvas.addEventListener("contextmenu", event => event.preventDefault());
    canvas.addEventListener("pointerdown", event => {
        const button = event.button ?? 0;
        if (event.pointerType !== "touch" && ![ 0, 1, 2 ].includes(button)) return;
        stopSphereRotation(true);
        viewFlight++;
        if (state.hover || state.hoverGroup) {
            state.hover = "";
            state.hoverGroup = "";
            schedule();
        }
        canvas.setPointerCapture(event.pointerId);
        state.pointers.set(event.pointerId, localPoint(event));
        if (state.pointers.size === 1) {
            state.gesture = {
                start: localPoint(event),
                last: localPoint(event),
                pan: button === 2 || button === 1 || event.shiftKey || event.ctrlKey || event.metaKey,
                click: button === 0
            };
            state.moved = false;
        } else if (state.pointers.size === 2) {
            const [a, b] = [ ...state.pointers.values() ];
            state.gesture = {
                distance: Math.hypot(a.x - b.x, a.y - b.y),
                center: {
                    x: (a.x + b.x) / 2,
                    y: (a.y + b.y) / 2
                },
                click: false
            };
            state.moved = true;
        }
        canvas.classList.add("dragging");
        canvas.style.cursor = "grabbing";
        $("#tooltip").hidden = true;
    });
    canvas.addEventListener("pointermove", event => {
        if (!state.pointers.has(event.pointerId) && canAutoRotate()) {
            $("#tooltip").hidden = true;
            canvas.style.cursor = "grab";
            return;
        }
        const point = localPoint(event);
        if (!state.pointers.has(event.pointerId)) {
            const group = state.mode === "topics" ? hitGroup(point.x, point.y) : "", key = group ? "" : hit(point.x, point.y);
            if (key !== state.hover || group !== state.hoverGroup) {
                state.hover = key;
                state.hoverGroup = group;
                schedule();
            }
            updateTooltip(event, key, group);
            canvas.style.cursor = group || key ? "pointer" : "grab";
            return;
        }
        state.pointers.set(event.pointerId, point);
        if (state.pointers.size >= 2) {
            const [a, b] = [ ...state.pointers.values() ], distance = Math.hypot(a.x - b.x, a.y - b.y), center = {
                x: (a.x + b.x) / 2,
                y: (a.y + b.y) / 2
            };
            if (state.gesture?.distance) {
                zoomAt(distance / state.gesture.distance, center.x, center.y);
                state.panX += center.x - state.gesture.center.x;
                state.panY += center.y - state.gesture.center.y;
            }
            state.gesture = {
                distance: distance,
                center: center
            };
            state.moved = true;
            schedule();
            return;
        }
        if (!state.gesture?.last) {
            state.gesture = {
                start: point,
                last: point,
                pan: false,
                click: false
            };
            return;
        }
        const dx = point.x - state.gesture.last.x, dy = point.y - state.gesture.last.y;
        if (Math.hypot(point.x - state.gesture.start.x, point.y - state.gesture.start.y) > 3) state.moved = true;
        if (state.moved) {
            if (state.gesture.pan || event.shiftKey || event.ctrlKey || event.metaKey) {
                state.panX += dx;
                state.panY += dy;
            } else if (state.mode === "topics" && state.layout === "sphere") {
                state.sphereOrientation = rotateSphere(state.sphereOrientation, dx, dy);
            } else {
                state.yaw = (state.yaw + dx * .005) % (2 * Math.PI);
                state.pitch = Math.max(-1.2, Math.min(1.2, state.pitch + dy * .005));
            }
            schedule();
        }
        state.gesture.last = point;
    });
    function finishPointer(event) {
        if (!state.pointers.has(event.pointerId)) return;
        const point = localPoint(event), click = !state.moved && state.pointers.size === 1 && state.gesture?.click;
        state.pointers.delete(event.pointerId);
        state.gesture = null;
        if (!state.pointers.size) {
            canvas.classList.remove("dragging");
            canvas.style.cursor = "grab";
        }
        if (!click) return;
        const group = state.mode === "topics" ? hitGroup(point.x, point.y) : "", key = hit(point.x, point.y);
        if (group) selectGroup(group); else if (key.startsWith("t:")) selectTopic(key.slice(2)); else if (key.startsWith("a:")) selectAuthor(key.slice(2)); else if (key.startsWith("v:")) openVideo(key.slice(2)); else if (state.mode === "topics" && (state.selected || state.selectedAuthor)) closeCard();
    }
    canvas.addEventListener("pointerup", finishPointer);
    canvas.addEventListener("pointercancel", event => {
        state.moved = true;
        finishPointer(event);
    });
    canvas.addEventListener("pointerleave", () => {
        if (!state.pointers.size) {
            state.hover = "";
            state.hoverGroup = "";
            $("#tooltip").hidden = true;
            schedule();
        }
    });
    document.addEventListener("keydown", event => {
        if (event.target instanceof HTMLInputElement) return;
        if (event.key === "/") {
            event.preventDefault();
            $("#search").focus();
        } else if (event.key === "+" || event.key === "=") zoomAt(1.2); else if (event.key === "-") zoomAt(.83); else if (event.key === "0") home(); else if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
            if (!$("#settings").hidden) setPanel($("#settings"), false); else if (state.mode === "network") {
                $("#network-back").click();
            } else if (state.selected || state.selectedAuthor) closeCard();
        }
    });
    const toolbar = $(".map-toolbar");
    if (toolbar && typeof ResizeObserver === "function") {
        toolbarObserver = new ResizeObserver(positionPanels);
        toolbarObserver.observe(toolbar);
    }
    window.addEventListener("resize", resize);
    if (state.settingsOpen) setPanel($("#settings"), true);
}

function startLayoutWorker(data) {
    if (typeof Worker !== "function") return null;
    let worker;
    try {
        worker = new Worker(new URL("./layouts.mjs", location.href), {
            type: "module",
            name: "scitopus-layout"
        });
    } catch {
        return null;
    }
    return new Promise(resolve => {
        let finished = false;
        const finish = result => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            worker.terminate();
            resolve(result);
        };
        const timeout = setTimeout(() => finish(null), 45e3);
        worker.addEventListener("message", event => finish(event.data?.error ? null : event.data));
        worker.addEventListener("error", event => {
            event.preventDefault?.();
            finish(null);
        });
        worker.addEventListener("messageerror", () => finish(null));
        try {
            worker.postMessage({
                categories: data.categories,
                topics: data.topics.map(({id: id, category: category, position: position}) => ({
                    id: id,
                    category: category,
                    position: position
                }))
            });
        } catch {
            finish(null);
        }
    });
}

function loadMessage(message) {
    $("#load-message").textContent = message;
    $("#load-progress").setAttribute("aria-valuetext", message);
}

function loadProgress(received, total, complete = false) {
    const bar = $("#load-progress"), value = $("#load-value"), arc = $("#load-arc"), dot = $("#load-dot");
    if (Number.isSafeInteger(total) && total > 0) {
        const percent = Math.min(complete ? 100 : 99, Math.floor(received * 100 / total));
        value.textContent = `${percent}%`;
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(percent));
        bar.setAttribute("aria-valuetext", `Загружено ${percent}% данных`);
        arc.setAttribute("stroke-dasharray", `${percent} ${100 - percent}`);
        dot.hidden = percent > 0;
    } else {
        value.textContent = `${Math.floor(received / 1024)} КБ`;
        bar.removeAttribute("aria-valuenow");
        bar.removeAttribute("aria-valuemin");
        bar.removeAttribute("aria-valuemax");
        bar.setAttribute("aria-valuetext", `Получено ${Math.floor(received / 1024)} КБ, общий размер неизвестен`);
        arc.setAttribute("stroke-dasharray", "0 100");
        dot.hidden = false;
    }
}

async function readGraphResponse(response, report = loadProgress) {
    const declared = Number(response.headers.get("x-graph-bytes"));
    const total = Number.isSafeInteger(declared) && declared > 0 ? declared : null;
    const reader = response.body?.getReader?.();
    report(0, total);
    if (!reader) {
        const text = await response.text(), received = (new TextEncoder).encode(text).byteLength;
        report(received, total === received ? total : null, true);
        return JSON.parse(text);
    }
    const decoder = new TextDecoder, parts = [];
    let received = 0, last = -1;
    while (true) {
        const {done: done, value: value} = await reader.read();
        if (done) break;
        received += value.byteLength;
        parts.push(decoder.decode(value, {
            stream: true
        }));
        const next = total ? Math.min(99, Math.floor(received * 100 / total)) : Math.floor(received / 1024);
        if (next !== last) {
            last = next;
            report(received, total);
        }
    }
    parts.push(decoder.decode());
    if (total) report(received, received === total ? total : null, true);
    return JSON.parse(parts.join(""));
}

function showLoadError(error) {
    $("#load-progress").hidden = true;
    loadMessage(`Не удалось открыть карту: ${error?.message || error}`);
    $("#load-retry").hidden = false;
}

async function init() {
    $("#load-retry").addEventListener("click", () => location.reload());
    try {
        loadMessage("Загружаем данные…");
        const response = await fetch("./topic-map.json", {
            cache: "no-store"
        });
        if (!response.ok) throw Error("Тематический индекс ещё не готов.");
        state.data = await readGraphResponse(response);
        if (!state.data.topics?.length) throw Error("В индексе нет тем.");
        loadMessage("Размещаем названия…");
        const workerResult = startLayoutWorker(state.data);
        for (const topic of state.data.topics) {
            const names = [ topic.label, ...topic.aliases || [] ].join(" ");
            topic._searchLabel = norm(names);
            topic._searchWords = searchTokens(names);
            topic._key = `t:${topic.id}`;
            topic._projected = {};
        }
        state.byId = new Map(state.data.topics.map(topic => [ topic.id, topic ]));
        state.rankedAll = state.data.topics.slice().sort((a, b) => b.count - a.count);
        state.minCount = Math.min(...state.data.topics.map(topic => topic.count));
        state.maxCount = Math.max(...state.data.topics.map(topic => topic.count), 1);
        for (const topic of state.data.topics) topic._prominence = Math.log1p(topic.count) / Math.log1p(state.maxCount);
        state.adj = new Map(state.data.topics.map(topic => [ topic.id, [] ]));
        for (const [a, b, weight] of state.data.edges) {
            state.adj.get(a)?.push({
                id: b,
                weight: weight
            });
            state.adj.get(b)?.push({
                id: a,
                weight: weight
            });
        }
        for (const list of state.adj.values()) list.sort((a, b) => b.weight - a.weight);
        const packed = workerResult ? await workerResult : null;
        if (packed) {
            try {
                state.layoutGroups = applyPackedLayouts(state.data, packed);
            } catch {
                state.layoutGroups = null;
            }
        }
        if (!state.layoutGroups) {
            await new Promise(resolve => setTimeout(resolve, 0));
            state.layoutGroups = createLayouts(state.data);
        }
        state.categories = new Set(state.data.categories);
        loadSettings();
        loadLayoutFromUrl();
        refreshVisible();
        categoryControls();
        setupControls();
        const snapshot = state.data.meta.catalogStats;
        $("#source-status").textContent = `Последняя дата упоминаний в исходном снимке: ${displayDate(state.data.meta.graphLastDate)}. ${snapshot ? `В каталоге на ${displayDate(snapshot.date)} — ${number(snapshot.total)} записей, из них ${number(snapshot.available)} доступных. ` : ""}После проверки каналов и правил видимости в индексе осталось ${number(state.data.meta.availableTitles)} видео; точки есть для ${number(state.data.meta.coveredVideos)} из них.`;
        loadMessage("Подготавливаем карту…");
        try {
            const module = await import("./space-renderer.mjs");
            space = module.createSpaceRenderer($("#stars"), categoryColor);
        } catch (error) {
            console.warn("WebGL unavailable; using the 2D fallback.", error);
            $("#stars").hidden = true;
        }
        setupMotionPreferences();
        resize();
        state.zoom = defaultZoom();
        if (state.layout === "cloud") state.cloudReferenceZoom = state.zoom;
        const url = new URL(location.href), requestedTopic = Number(url.searchParams.get("topic")), topic = state.data.meta.topicRedirects?.[requestedTopic] || requestedTopic, author = url.searchParams.get("author"), filterId = url.searchParams.get("topicAuthor");
        if (topic && state.byId.has(topic)) selectTopic(topic, {
            center: true,
            author: /^UC[\w-]{22}$/.test(filterId || "") ? {
                id: filterId,
                name: filterId
            } : null
        });
        if (author) selectAuthor(author);
        if (!state.selected && !state.selectedAuthor) startSphereRotation();
    } catch (error) {
        showLoadError(error);
    }
}

init();