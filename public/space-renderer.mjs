import * as THREE from "./vendor/three.module.js";

import { cloudDepthFactor, overviewGlowFactor } from "./layouts.mjs";

export function createSpaceRenderer(canvas, categoryColor) {
    const renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: false,
        powerPreference: "high-performance"
    });
    renderer.setClearColor(0, 0);
    const scene = new THREE.Scene;
    const group = new THREE.Group;
    scene.add(group);
    const distantGroup = new THREE.Group;
    scene.add(distantGroup);
    const camera = new THREE.PerspectiveCamera(50, 1, .001, 100);
    const distantPositions = [], distantSizes = [];
    for (let i = 0; i < 1200; i++) {
        const y = 1 - 2 * (i + .5) / 1200, angle = i * 2.3999632297, r = Math.sqrt(1 - y * y) * 16;
        distantPositions.push(Math.cos(angle) * r, y * 16, Math.sin(angle) * r);
        distantSizes.push(i % 19 === 0 ? 1.8 : i % 5 === 0 ? 1.2 : .8);
    }
    const distantGeometry = new THREE.BufferGeometry;
    distantGeometry.setAttribute("position", new THREE.Float32BufferAttribute(distantPositions, 3));
    distantGeometry.setAttribute("pointSize", new THREE.Float32BufferAttribute(distantSizes, 1));
    const distantMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            pixelRatio: {
                value: 1
            }
        },
        vertexShader: `\n      attribute float pointSize;uniform float pixelRatio;varying float light;\n      void main(){\n        vec4 eye=modelViewMatrix*vec4(position,1.0);\n        light=.23;\n        gl_PointSize=pointSize*pixelRatio;gl_Position=projectionMatrix*eye;\n      }`,
        fragmentShader: `\n      varying float light;\n      void main(){float r=length(gl_PointCoord-vec2(.5))*2.0;\n        if(r>1.0)discard;gl_FragColor=vec4(.68,.75,1.0,light*(1.0-r*.5));}`
    });
    const distantStars = new THREE.Points(distantGeometry, distantMaterial);
    distantStars.name = "background-stars";
    distantGroup.add(distantStars);
    const sphereShell = new THREE.Mesh(new THREE.SphereGeometry(.98, 48, 32), new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `\n      varying vec3 n; varying vec3 eye;\n      void main(){vec4 v=modelViewMatrix*vec4(position,1.0);n=normalize(normalMatrix*normal);\n        eye=normalize(-v.xyz);gl_Position=projectionMatrix*v;}\n    `,
        fragmentShader: `\n      varying vec3 n; varying vec3 eye;\n      void main(){float rim=pow(1.0-abs(dot(normalize(n),normalize(eye))),2.8);\n        gl_FragColor=vec4(.34,.52,.83,rim*.11);}\n    `
    }));
    sphereShell.name = "sphere-guide";
    group.add(sphereShell);
    const sphereSurface = {
        value: 0
    };
    const overviewGlow = {
        value: 4 / 9
    };
    const overviewLineGlow = {
        value: 2 / 3
    };
    const overlapGlow = {
        value: 1
    };
    const starMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `\n      attribute float size;\n      attribute vec3 starColor;\n      attribute float opacity;\n      attribute float nodeId;\n      attribute float categoryIndex;\n      varying vec3 vColor;\n      varying float vOpacity;\n      uniform float screenScale;\n      uniform float hovered;\n      uniform float selected;\n      uniform float hoverCategory;\n      uniform float sphereSurface;\n      void main() {\n        vColor = starColor;\n        float focus=(abs(nodeId-hovered)<.5||abs(nodeId-selected)<.5)?1.0:0.0;\n        float category=abs(categoryIndex-hoverCategory)<.5?1.0:0.0;\n        float face=smoothstep(-.18,.18,(modelMatrix*vec4(position,0.0)).z);\n        vOpacity = opacity*.90*(1.0+.5*focus+.18*category)*mix(1.0,mix(.34,1.0,face),sphereSurface);\n        vec4 mv = modelViewMatrix * vec4(position, 1.0);\n        gl_Position = projectionMatrix * mv;\n        gl_PointSize = clamp(size * (1.0+.7*focus+.18*category) * screenScale * 2.45 / max(.04, -mv.z), 2.0, 120.0);\n      }`,
        fragmentShader: `\n      varying vec3 vColor;\n      varying float vOpacity;\n      uniform float overviewGlow;\n      uniform float overlapGlow;\n      void main() {\n        float d = length(gl_PointCoord - vec2(.5)) * 2.0;\n        float glow = exp(-d*d*4.5);\n        float core = exp(-d*d*19.0);\n        float alpha = (glow*.55 + core*.95) * vOpacity * overviewGlow * overlapGlow;\n        if (d > 1.0 || alpha < .006) discard;\n        gl_FragColor = vec4(mix(vColor, vec3(1.0), core*.7), alpha);\n      }`,
        uniforms: {
            screenScale: {
                value: 1
            },
            hovered: {
                value: -1
            },
            selected: {
                value: -1
            },
            hoverCategory: {
                value: -1
            },
            sphereSurface: sphereSurface,
            overviewGlow: overviewGlow,
            overlapGlow: overlapGlow
        }
    });
    const nebulaMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `\n      attribute vec3 hazeColor;\n      attribute float hazeSize;\n      varying vec3 vColor;\n      uniform float screenScale;\n      void main() {\n        vColor=hazeColor;\n        vec4 mv=modelViewMatrix*vec4(position,1.0);\n        gl_Position=projectionMatrix*mv;\n        gl_PointSize=clamp(hazeSize*screenScale*2.45/max(.04,-mv.z),20.0,300.0);\n      }`,
        fragmentShader: `\n      varying vec3 vColor;\n      uniform float overviewGlow;\n      uniform float overlapGlow;\n      void main() {\n        float d=length(gl_PointCoord-vec2(.5))*2.0;\n        if(d>1.0) discard;\n        float alpha=pow(max(0.0,1.0-d),2.4)*.075*overviewGlow*overlapGlow;\n        gl_FragColor=vec4(vColor,alpha);\n      }`,
        uniforms: {
            screenScale: {
                value: 1
            },
            overviewGlow: overviewGlow,
            overlapGlow: overlapGlow
        }
    });
    const nebula = new THREE.Points(new THREE.BufferGeometry, nebulaMaterial);
    nebula.name = "category-haze";
    group.add(nebula);
    let stars = new THREE.Points(new THREE.BufferGeometry, starMaterial);
    stars.name = "title-stars";
    group.add(stars);
    const haloMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            screenScale: {
                value: 1
            },
            sphereSurface: sphereSurface,
            overviewGlow: overviewGlow,
            overlapGlow: overlapGlow
        },
        vertexShader: `\n      attribute vec3 haloColor;attribute float haloSize;attribute float haloOpacity;\n      uniform float screenScale;uniform float sphereSurface;varying vec3 tint;varying float alpha;\n      void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);gl_Position=projectionMatrix*mv;\n        gl_PointSize=clamp(haloSize*4.2*screenScale*2.45/max(.04,-mv.z),4.0,80.0);\n        float face=smoothstep(-.18,.18,(modelMatrix*vec4(position,0.0)).z);\n        tint=haloColor;alpha=haloOpacity*mix(1.0,mix(.34,1.0,face),sphereSurface);}`,
        fragmentShader: `\n      varying vec3 tint;varying float alpha;uniform float overviewGlow;uniform float overlapGlow;\n      void main(){float r=length(gl_PointCoord-vec2(.5))*2.0;if(r>1.0)discard;\n        gl_FragColor=vec4(tint,alpha*.07*exp(-r*r*4.0)*overviewGlow*overlapGlow);}`
    });
    const halos = new THREE.Points(new THREE.BufferGeometry, haloMaterial);
    halos.name = "star-halos";
    group.add(halos);
    const overviewLineMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            viewport: {
                value: new THREE.Vector2(1, 1)
            },
            overviewLineGlow: overviewLineGlow,
            overlapGlow: overlapGlow
        },
        vertexShader: `\n      attribute vec3 otherEnd;\n      attribute vec3 lineTint;\n      uniform vec2 viewport;\n      varying vec3 tint;\n      varying float visibility;\n      void main(){\n        vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.0);\n        vec4 b=projectionMatrix*modelViewMatrix*vec4(otherEnd,1.0);\n        tint=lineTint;\n        float aw=abs(a.w)<.001?(a.w<0.0?-.001:.001):a.w;\n        float bw=abs(b.w)<.001?(b.w<0.0?-.001:.001):b.w;\n        float pixels=length((a.xy/aw-b.xy/bw)*viewport*.5);\n        float shortSide=min(viewport.x,viewport.y);\n        visibility=1.0-.8*smoothstep(shortSide*.22,shortSide*.60,pixels);\n        gl_Position=a;\n      }`,
        fragmentShader: `\n      varying vec3 tint;\n      varying float visibility;\n      uniform float overviewLineGlow;\n      uniform float overlapGlow;\n      void main(){gl_FragColor=vec4(tint,visibility*.16*overviewLineGlow*overlapGlow);}`
    });
    let lines = new THREE.LineSegments(new THREE.BufferGeometry, overviewLineMaterial);
    lines.name = "topic-edges";
    group.add(lines);
    const focusLines = new THREE.LineSegments(new THREE.BufferGeometry, new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: .58,
        depthWrite: false
    }));
    focusLines.name = "focused-topic-edges";
    group.add(focusLines);
    const point = new THREE.Vector3, worldPoint = new THREE.Vector3;
    const rgb = new THREE.Color;
    const projection = new THREE.Matrix4;
    const expandedProjection = new THREE.Matrix4, frustum = new THREE.Frustum;
    let oldVisible = null, oldOverview = null, oldLinks = "", oldSelected = -1, oldLayout = "";
    let width = 0, height = 0, ratio = 0;
    let buckets = null, bucketVisible = null, bucketLayout = "", candidateCache = null, indexedCandidates = null;
    function buildBuckets(state) {
        const cells = new Map, step = .125;
        for (const topic of state.visible) {
            const p = topic._positions[state.layout], key = `${Math.floor(p[0] / step)},${Math.floor(p[1] / step)},${Math.floor(p[2] / step)}`;
            let cell = cells.get(key);
            if (!cell) {
                cell = {
                    min: [ ...p ],
                    max: [ ...p ],
                    topics: []
                };
                cells.set(key, cell);
            }
            for (let axis = 0; axis < 3; axis++) {
                cell.min[axis] = Math.min(cell.min[axis], p[axis]);
                cell.max[axis] = Math.max(cell.max[axis], p[axis]);
            }
            cell.topics.push(topic);
        }
        buckets = [ ...cells.values() ].map(cell => ({
            topics: cell.topics,
            box: new THREE.Box3(new THREE.Vector3(...cell.min), new THREE.Vector3(...cell.max))
        }));
        bucketVisible = state.visible;
        bucketLayout = state.layout;
    }
    function visibleTopics(state) {
        if (state.zoom < 1.45 || state.visible.length < 1e3) return state.visible;
        const cameraKey = [ state.layout, state.zoom, state.yaw, state.pitch, state.panX, state.panY, state.width, state.height, ...state.sphereOrientation || [] ];
        if (candidateCache && candidateCache.visible === state.visible && cameraKey.length === candidateCache.camera.length && cameraKey.every((value, i) => value === candidateCache.camera[i])) return candidateCache.topics;
        if (bucketVisible !== state.visible || bucketLayout !== state.layout) buildBuckets(state);
        const margin = 160;
        expandedProjection.makeScale(1 / (1 + 2 * margin / state.width), 1 / (1 + 2 * margin / state.height), 1).multiply(projection);
        frustum.setFromProjectionMatrix(expandedProjection);
        const topics = [];
        for (const cell of buckets) if (frustum.intersectsBox(cell.box)) topics.push(...cell.topics);
        candidateCache = {
            visible: state.visible,
            camera: cameraKey,
            topics: topics
        };
        return topics;
    }
    function indexVisibleTopics(state, topics) {
        if (indexedCandidates === topics) return;
        const starIndex = stars.geometry.getIndex(), haloIndex = halos.geometry.getIndex();
        let halosCount = 0;
        for (let i = 0; i < topics.length; i++) {
            const index = topics[i]._renderIndex;
            starIndex.array[i] = index;
            if (index % 6 === 0) haloIndex.array[halosCount++] = index / 6;
        }
        starIndex.needsUpdate = true;
        haloIndex.needsUpdate = true;
        stars.geometry.setDrawRange(0, topics.length);
        halos.geometry.setDrawRange(0, halosCount);
        indexedCandidates = topics;
    }
    function syncCamera(state) {
        const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
        const narrowness = Math.max(.1, Math.min(1, state.width / Math.max(1, state.height)));
        const limitingAngle = Math.atan(Math.tan(halfFov) * narrowness);
        const sphereFit = 1.2 * .99 / Math.sin(limitingAngle);
        const cloudFit = Math.max(2.5, 1.17 / (Math.tan(halfFov) * narrowness));
        const distance = (state.layout === "sphere" ? sphereFit : cloudFit) / state.zoom;
        camera.position.set(0, 0, distance);
        camera.aspect = state.width / Math.max(1, state.height);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        const worldPerPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, state.height);
        group.position.set(state.panX * worldPerPixel, -state.panY * worldPerPixel, 0);
        if (state.layout === "sphere" && state.sphereOrientation) group.quaternion.set(...state.sphereOrientation); else group.rotation.set(state.pitch, state.yaw, 0, "YXZ");
        if (state.layout === "sphere") group.scale.set(1, 1, 1); else group.scale.set(1.12, .84, cloudDepthFactor(state.layout, state.zoom));
        sphereShell.visible = state.layout === "sphere";
        sphereSurface.value = state.layout === "sphere" && distance > 1.05 ? 1 : 0;
        group.updateMatrixWorld(true);
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld);
    }
    function rebuild(state) {
        const geometryChanged = state.visible !== oldVisible || state.layout !== oldLayout;
        const selectionChanged = state.selected !== oldSelected;
        const linesChanged = geometryChanged || state.overviewEdges !== oldOverview || state.links !== oldLinks;
        const focusChanged = geometryChanged || selectionChanged || state.links !== oldLinks;
        const vertices = [], colors = [], sizes = [], opacities = [], nodeIds = [], categoryIndices = [], edgeVertices = [], edgeOther = [], edgeColors = [], focusVertices = [], focusColors = [], hazeVertices = [], hazeColors = [], hazeSizes = [];
        const related = new Set((state.adj.get(state.selected) || []).map(x => x.id));
        if (geometryChanged || selectionChanged) for (const [index, topic] of state.visible.entries()) {
            if (geometryChanged) {
                topic._renderIndex = index;
                vertices.push(...topic._positions[state.layout]);
                rgb.set(categoryColor(topic._colorCategory || topic.category)).convertLinearToSRGB();
                colors.push(rgb.r, rgb.g, rgb.b);
                const prominence = topic._prominence ?? Math.log1p(topic.count) / Math.log1p(state.maxCount);
                sizes.push(3.2 + 9.5 * Math.pow(prominence, 2.5));
                nodeIds.push(topic.id);
                categoryIndices.push(state.data.categories.indexOf(topic._colorCategory || topic.category));
            }
            opacities.push(state.selected && topic.id !== state.selected && !related.has(topic.id) ? .42 : .95);
        }
        if (geometryChanged) {
            const samples = new Map;
            for (const topic of state.visible) {
                const category = topic._colorCategory || topic.category;
                if (!samples.has(category)) samples.set(category, []);
                samples.get(category).push(topic);
            }
            for (const category of state.data.categories) {
                const center = state.layoutGroups[state.layout]?.[category];
                if (!state.categories.has(category) || !center) continue;
                hazeVertices.push(...center);
                rgb.set(categoryColor(category)).convertLinearToSRGB();
                hazeColors.push(rgb.r, rgb.g, rgb.b);
                hazeSizes.push(155);
                const candidates = samples.get(category) || [];
                for (let i = 0; i < Math.min(4, candidates.length); i++) {
                    const topic = candidates[Math.floor((i + .5) * candidates.length / Math.min(4, candidates.length))];
                    hazeVertices.push(...topic._positions[state.layout]);
                    hazeColors.push(rgb.r, rgb.g, rgb.b);
                    hazeSizes.push(90);
                }
            }
        }
        function addEdge(a, b, focused) {
            if (!state.visibleIds.has(a) || !state.visibleIds.has(b)) return;
            const one = state.byId.get(a), two = state.byId.get(b);
            if (!one || !two) return;
            const p = one._positions[state.layout], q = two._positions[state.layout];
            const positions = focused ? focusVertices : edgeVertices, shades = focused ? focusColors : edgeColors;
            positions.push(...p, ...q);
            if (!focused) edgeOther.push(...q, ...p);
            rgb.set(categoryColor(one._colorCategory || one.category));
            if (!focused) rgb.convertLinearToSRGB();
            shades.push(rgb.r, rgb.g, rgb.b);
            rgb.set(categoryColor(two._colorCategory || two.category));
            if (!focused) rgb.convertLinearToSRGB();
            shades.push(rgb.r, rgb.g, rgb.b);
        }
        if (linesChanged && state.links === "all") for (const [a, b] of state.overviewEdges || []) addEdge(a, b, false);
        if (focusChanged && state.links !== "none" && state.selected) for (const next of state.adj.get(state.selected) || []) addEdge(state.selected, next.id, true);
        if (geometryChanged) {
            const geometry = new THREE.BufferGeometry;
            geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
            geometry.setAttribute("starColor", new THREE.Float32BufferAttribute(colors, 3));
            geometry.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
            geometry.setAttribute("opacity", new THREE.Float32BufferAttribute(opacities, 1));
            geometry.setAttribute("nodeId", new THREE.Float32BufferAttribute(nodeIds, 1));
            geometry.setAttribute("categoryIndex", new THREE.Float32BufferAttribute(categoryIndices, 1));
            const IndexArray = state.visible.length > 65535 ? Uint32Array : Uint16Array;
            geometry.setIndex(new THREE.BufferAttribute(new IndexArray(state.visible.length), 1).setUsage(THREE.DynamicDrawUsage));
            stars.geometry.dispose();
            stars.geometry = geometry;
            const haloPositions = [], haloColors = [], haloSizes = [], haloOpacities = [];
            for (let i = 0; i < state.visible.length; i += 6) {
                haloPositions.push(...state.visible[i]._positions[state.layout]);
                haloColors.push(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
                haloSizes.push(sizes[i]);
                haloOpacities.push(opacities[i]);
            }
            const haloGeometry = new THREE.BufferGeometry;
            haloGeometry.setAttribute("position", new THREE.Float32BufferAttribute(haloPositions, 3));
            haloGeometry.setAttribute("haloColor", new THREE.Float32BufferAttribute(haloColors, 3));
            haloGeometry.setAttribute("haloSize", new THREE.Float32BufferAttribute(haloSizes, 1));
            haloGeometry.setAttribute("haloOpacity", new THREE.Float32BufferAttribute(haloOpacities, 1));
            haloGeometry.setIndex(new THREE.BufferAttribute(new IndexArray(haloPositions.length / 3), 1).setUsage(THREE.DynamicDrawUsage));
            halos.geometry.dispose();
            halos.geometry = haloGeometry;
            const fog = new THREE.BufferGeometry;
            fog.setAttribute("position", new THREE.Float32BufferAttribute(hazeVertices, 3));
            fog.setAttribute("hazeColor", new THREE.Float32BufferAttribute(hazeColors, 3));
            fog.setAttribute("hazeSize", new THREE.Float32BufferAttribute(hazeSizes, 1));
            nebula.geometry.dispose();
            nebula.geometry = fog;
        } else if (selectionChanged) {
            const starOpacity = stars.geometry.getAttribute("opacity");
            starOpacity.array.set(opacities);
            starOpacity.needsUpdate = true;
            const haloAlpha = halos.geometry.getAttribute("haloOpacity");
            for (let i = 0; i < haloAlpha.count; i++) haloAlpha.array[i] = opacities[i * 6];
            haloAlpha.needsUpdate = true;
        }
        if (linesChanged) {
            const edges = new THREE.BufferGeometry;
            edges.setAttribute("position", new THREE.Float32BufferAttribute(edgeVertices, 3));
            edges.setAttribute("otherEnd", new THREE.Float32BufferAttribute(edgeOther, 3));
            edges.setAttribute("lineTint", new THREE.Float32BufferAttribute(edgeColors, 3));
            lines.geometry.dispose();
            lines.geometry = edges;
        }
        if (focusChanged) {
            const focused = new THREE.BufferGeometry;
            focused.setAttribute("position", new THREE.Float32BufferAttribute(focusVertices, 3));
            focused.setAttribute("color", new THREE.Float32BufferAttribute(focusColors, 3));
            focusLines.geometry.dispose();
            focusLines.geometry = focused;
        }
        oldVisible = state.visible;
        oldOverview = state.overviewEdges;
        oldLinks = state.links;
        oldSelected = state.selected;
        oldLayout = state.layout;
        if (geometryChanged) {
            bucketVisible = null;
            candidateCache = null;
            indexedCandidates = null;
        }
    }
    function render(state) {
        canvas.hidden = false;
        const nextRatio = Math.min(state.dpr, state.width < 700 ? 1.25 : 1.5);
        if (width !== state.width || height !== state.height || ratio !== nextRatio) {
            ratio = nextRatio;
            width = state.width;
            height = state.height;
            renderer.setPixelRatio(ratio);
            renderer.setSize(width, height, false);
            distantGeometry.setDrawRange(0, width < 700 ? 600 : 1200);
        }
        starMaterial.uniforms.screenScale.value = Math.max(.7, Math.min(1.4, state.height / 800));
        nebulaMaterial.uniforms.screenScale.value = starMaterial.uniforms.screenScale.value;
        haloMaterial.uniforms.screenScale.value = starMaterial.uniforms.screenScale.value;
        overviewGlow.value = overviewGlowFactor(state.zoom);
        overviewLineGlow.value = Math.sqrt(overviewGlow.value);
        overlapGlow.value = state.layout === "sphere" ? 1 : .5 + .5 * Math.max(0, Math.min(1, (overviewGlow.value - 4 / 9) / (1 - 4 / 9)));
        starMaterial.uniforms.hovered.value = state.hover?.startsWith("t:") ? Number(state.hover.slice(2)) : -1;
        starMaterial.uniforms.selected.value = state.selected || -1;
        starMaterial.uniforms.hoverCategory.value = state.hoverGroup ? state.data.categories.indexOf(state.hoverGroup) : -1;
        distantMaterial.uniforms.pixelRatio.value = ratio;
        overviewLineMaterial.uniforms.viewport.value.set(state.width, state.height);
        syncCamera(state);
        if (state.visible !== oldVisible || state.overviewEdges !== oldOverview || state.links !== oldLinks || state.selected !== oldSelected || state.layout !== oldLayout) rebuild(state);
        indexVisibleTopics(state, visibleTopics(state));
        renderer.render(scene, camera);
    }
    function project(pos, state, result = {}) {
        point.set(...pos).applyMatrix4(projection);
        result.x = (point.x + 1) * state.width / 2;
        result.y = (1 - point.y) * state.height / 2;
        result.z = point.z;
        result.behind = point.z < -1 || point.z > 1;
        result.back = Boolean(sphereSurface.value && worldPoint.set(...pos).applyMatrix4(group.matrixWorld).z < -.1);
        result.perspective = 1;
        return result;
    }
    function projectTopics(topics, state) {
        const m = projection.elements, world = group.matrixWorld.elements, halfWidth = state.width / 2, halfHeight = state.height / 2, onscreen = [];
        for (const topic of topics) {
            const [x, y, z] = topic._positions[state.layout], p = topic._projected, inv = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
            p.x = ((m[0] * x + m[4] * y + m[8] * z + m[12]) * inv + 1) * halfWidth;
            p.y = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv) * halfHeight;
            p.z = (m[2] * x + m[6] * y + m[10] * z + m[14]) * inv;
            p.behind = p.z < -1 || p.z > 1;
            p.back = Boolean(sphereSurface.value && world[2] * x + world[6] * y + world[10] * z + world[14] < -.1);
            p.perspective = 1;
            topic._ringRadius = 0;
            state.projected.set(topic._key, p);
            if (!p.behind && p.x >= 0 && p.x <= state.width && p.y >= 0 && p.y <= state.height) onscreen.push(topic);
        }
        return onscreen;
    }
    return {
        render: render,
        project: project,
        projectTopics: projectTopics,
        syncCamera: syncCamera,
        visibleTopics: visibleTopics,
        hide: () => {
            canvas.hidden = true;
        }
    };
}