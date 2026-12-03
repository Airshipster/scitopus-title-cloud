import http from "node:http";

import fs from "node:fs";

import path from "node:path";

import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url)), publicRoot = path.join(root, "public"), port = Number(process.env.PORT || 4173);

const categories = [ "Физика", "Биология", "История", "Технологии", "Астрономия" ];

const topics = Array.from({
    length: 360
}, (_, i) => {
    const category = categories[i % categories.length], z = 1 - 2 * (i + .5) / 360, angle = i * 2.3999632297, r = Math.sqrt(1 - z * z);
    return {
        id: i + 1,
        label: "Тема " + (i + 1),
        count: 1 + i % 9,
        category: category,
        categoryCounts: {
            [category]: 1 + i % 9
        },
        authorCount: 0,
        position: [ r * Math.cos(angle), r * Math.sin(angle), z ],
        aliases: []
    };
});

const edges = topics.flatMap((topic, i) => [ 1, 7, 17 ].map(offset => [ topic.id, topics[(i + offset) % topics.length].id, 2 ]));

const graph = {
    topics: topics,
    edges: edges,
    categories: categories,
    meta: {
        generatedAt: "2026-01-01",
        source: "synthetic",
        availableTitles: 0,
        coveredVideos: 0,
        topicCount: topics.length,
        associations: 0,
        mentionedVideos: 0,
        mentionLinks: 0,
        graphLastDate: "2026-01-01",
        topicRedirects: {}
    }
};

const types = {
    ".html": "text/html; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".webp": "image/webp"
};

function json(response, value, status = 200) {
    response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });
    response.end(JSON.stringify(value));
}

function send(response, file) {
    fs.readFile(file, (error, data) => {
        if (error) {
            response.writeHead(404);
            response.end("Not found");
            return;
        }
        response.writeHead(200, {
            "Content-Type": types[path.extname(file)] || "application/octet-stream"
        });
        response.end(data);
    });
}

http.createServer((request, response) => {
    const url = new URL(request.url || "/", "https://example.invalid");
    let pathname = url.pathname;
    if (pathname === "/content-cloud") pathname = "/"; else if (pathname.startsWith("/content-cloud/")) pathname = pathname.slice("/content-cloud".length);
    if (pathname === "/topic-map.json") return json(response, graph);
    if (pathname === "/api/stats") return json(response, {
        topics: topics.length,
        videos: 0
    });
    if (pathname === "/api/authors") return json(response, {
        authors: []
    });
    if (pathname.startsWith("/api/topic/")) {
        const topic = topics.find(item => String(item.id) === pathname.slice("/api/topic/".length));
        return topic ? json(response, {
            topic: topic,
            filterAuthor: null,
            total: 0,
            authorCount: 0,
            offset: 0,
            hasMore: false,
            nextOffset: 0,
            videos: []
        }) : json(response, {
            error: "Not found"
        }, 404);
    }
    if (pathname.startsWith("/api/author/")) return json(response, {
        error: "Not found"
    }, 404);
    if (pathname === "/vendor/three.module.js") return send(response, path.join(root, "node_modules/three/build/three.module.js"));
    if (pathname === "/vendor/three.core.js") return send(response, path.join(root, "node_modules/three/build/three.core.js"));
    if (pathname === "/") pathname = "/index.html";
    const file = path.resolve(publicRoot, "." + pathname);
    if (!file.startsWith(publicRoot + path.sep) || pathname.split("/").some(part => part.startsWith("."))) {
        response.writeHead(404);
        response.end("Not found");
        return;
    }
    send(response, file);
}).listen(port);