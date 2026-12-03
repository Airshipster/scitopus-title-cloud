function random(seed) {
    let x = Math.imul(seed ^ seed >>> 16, 73244475);
    x = Math.imul(x ^ x >>> 16, 73244475);
    return ((x ^ x >>> 16) >>> 0) / 4294967296;
}

function multiplyQuaternion(a, b) {
    const [x, y, z, w] = a, [X, Y, Z, W] = b;
    return [ w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z ];
}

export function initialSphereOrientation() {
    return rotateSphere([ 0, 0, 0, 1 ], .1 / .005, .08 / .005);
}

export function rotateSphere(orientation, dx, dy) {
    const hx = dy * .005 / 2, hy = dx * .005 / 2;
    const horizontal = [ 0, Math.sin(hy), 0, Math.cos(hy) ], vertical = [ Math.sin(hx), 0, 0, Math.cos(hx) ];
    const q = multiplyQuaternion(vertical, multiplyQuaternion(horizontal, orientation)), length = Math.hypot(...q);
    return q.map(value => value / length);
}

export function transformSphere(orientation, point, result = []) {
    const [x, y, z, w] = orientation, [px, py, pz] = point;
    const tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px);
    result[0] = px + w * tx + y * tz - z * ty;
    result[1] = py + w * ty + z * tx - x * tz;
    result[2] = pz + w * tz + x * ty - y * tx;
    return result;
}

export function cloudDepthFactor(layout, zoom) {
    if (layout === "sphere") return 1;
    const inverse = 1 / Math.max(.01, zoom);
    const t = Math.max(0, Math.min(1, (inverse - 1 / 13) / (1 / 2.2 - 1 / 13)));
    return t * t * (3 - 2 * t);
}

export function overviewGlowFactor(zoom) {
    const t = Math.max(0, Math.min(1, (zoom - 1) / 1.25));
    const prior = 2 / 3 + t * t * (3 - 2 * t) / 3;
    return prior * prior;
}

export function createLayouts(data) {
    const count = data.categories.length || 1;
    const groups = {
        cloud: {},
        sphere: {},
        galaxy: {}
    };
    const categorySizes = new Map(data.categories.map(category => [ category, 0 ]));
    for (const topic of data.topics) categorySizes.set(topic.category, (categorySizes.get(topic.category) || 0) + 1);
    const sphereGroups = new Map;
    data.categories.forEach((category, index) => {
        const size = categorySizes.get(category) || 0, y = 1 - 2 * (index + .5) / count;
        const longitude = index * 2.399963229728653 + .4, h = Math.sqrt(Math.max(0, 1 - y * y));
        const center = [ h * Math.cos(longitude), y, h * Math.sin(longitude) ];
        sphereGroups.set(category, {
            center: center,
            size: size,
            next: 0,
            slots: []
        });
    });
    const spherePoints = [], candidates = [], bands = [ ...sphereGroups.values() ];
    for (let i = 0; i < data.topics.length; i++) {
        const y = 1 - 2 * (i + .5) / data.topics.length, a = i * 2.399963229728653 + .4, h = Math.sqrt(Math.max(0, 1 - y * y));
        const point = [ h * Math.cos(a), y, h * Math.sin(a) ];
        spherePoints.push(point);
        bands.forEach((band, j) => {
            if (band.size) candidates.push({
                i: i,
                j: j,
                d: 1 - point.reduce((sum, v, k) => sum + v * band.center[k], 0)
            });
        });
    }
    candidates.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
    const assigned = new Uint8Array(spherePoints.length);
    for (const {i: i, j: j} of candidates) {
        const band = bands[j];
        if (!assigned[i] && band.slots.length < band.size) {
            band.slots.push(spherePoints[i]);
            assigned[i] = 1;
        }
    }
    for (const topic of data.topics) {
        const index = Math.max(0, data.categories.indexOf(topic.category));
        const band = sphereGroups.get(topic.category), point = band.slots[band.next++];
        const radius = .965 + .025 * random(topic.id + 907);
        const sphere = point.map(value => radius * value);
        const arm = index % 3, base = .19 + .67 * (Math.floor(index / 3) + .5) / Math.ceil(count / 3);
        const spiralAngle = arm * Math.PI * 2 / 3 + base * 5.3;
        const spread = Math.sqrt(random(topic.id + 617)) * .17;
        const a = random(topic.id + 73) * Math.PI * 2;
        const galaxy = [ Math.cos(spiralAngle) * base + Math.cos(a) * spread, Math.sin(spiralAngle) * base + Math.sin(a) * spread, (random(topic.id + 953) - .5) * .19 ];
        topic._positions = {
            cloud: [ ...topic.position ],
            sphere: sphere,
            galaxy: galaxy
        };
    }
    for (const mode of [ "cloud", "sphere", "galaxy" ]) {
        const min = [ Infinity, Infinity, Infinity ], max = [ -Infinity, -Infinity, -Infinity ], sums = {};
        for (const topic of data.topics) for (let axis = 0; axis < 3; axis++) {
            min[axis] = Math.min(min[axis], topic._positions[mode][axis]);
            max[axis] = Math.max(max[axis], topic._positions[mode][axis]);
        }
        const center = min.map((value, axis) => (value + max[axis]) / 2);
        for (const topic of data.topics) {
            const point = topic._positions[mode];
            const group = sums[topic.category] ||= {
                total: [ 0, 0, 0 ],
                count: 0
            };
            for (let axis = 0; axis < 3; axis++) {
                point[axis] -= center[axis];
                group.total[axis] += point[axis];
            }
            group.count++;
        }
        for (const [category, group] of Object.entries(sums)) {
            groups[mode][category] = mode === "sphere" ? sphereGroups.get(category).center.map((value, axis) => value * .985 - center[axis]) : group.total.map(value => value / group.count);
        }
    }
    return groups;
}

export function packLayouts(data) {
    const groups = createLayouts(data), positions = new Float64Array(data.topics.length * 9);
    for (let i = 0; i < data.topics.length; i++) {
        const p = data.topics[i]._positions, offset = i * 9;
        positions.set(p.cloud, offset);
        positions.set(p.sphere, offset + 3);
        positions.set(p.galaxy, offset + 6);
    }
    return {
        groups: groups,
        positions: positions
    };
}

export function applyPackedLayouts(data, result) {
    const positions = result?.positions;
    if (!(positions instanceof Float64Array) || positions.length !== data.topics.length * 9 || !result.groups) throw Error("Некорректная раскладка карты.");
    for (let i = 0; i < data.topics.length; i++) {
        const offset = i * 9;
        data.topics[i]._positions = {
            cloud: Array.from(positions.subarray(offset, offset + 3)),
            sphere: Array.from(positions.subarray(offset + 3, offset + 6)),
            galaxy: Array.from(positions.subarray(offset + 6, offset + 9))
        };
    }
    return result.groups;
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
    self.addEventListener("message", event => {
        try {
            const result = packLayouts(event.data);
            self.postMessage(result, [ result.positions.buffer ]);
        } catch (error) {
            self.postMessage({
                error: String(error?.message || error)
            });
        }
    });
}

export function chooseOverviewEdges(edges, visibleIds) {
    const strongest = new Map;
    for (const edge of edges) {
        const [a, b, weight] = edge;
        if (!visibleIds.has(a) || !visibleIds.has(b)) continue;
        for (const id of [ a, b ]) {
            if (!strongest.has(id) || weight > strongest.get(id)[2]) strongest.set(id, edge);
        }
    }
    const unique = new Map;
    for (const edge of strongest.values()) {
        const [a, b] = edge, key = `${Math.min(a, b)}:${Math.max(a, b)}`;
        unique.set(key, edge);
    }
    return [ ...unique.values() ];
}