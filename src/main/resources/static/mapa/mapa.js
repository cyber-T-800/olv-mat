import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CSS2DRenderer, CSS2DObject} from 'three/addons/renderers/CSS2DRenderer.js';
import {FLOORS} from './mapa-data.js';

const SCALE = 0.1;          // px pôvodnej mapy -> jednotky scény
const FLOOR_GAP = 6;        // výška medzi poschodiami
const WALL_H = 0.9;
const WALL_T = 0.15;
const CENTER = [290, 400];  // stred pôdorysu (px)

const COLORS = {
    slab: 0x1d1a4d,
    wall: 0x2a2670,
    room: 0xff2d95,
    roomGeneric: 0x5a4d9e,
    highlight: 0xf3e03b,
    stairs: 0xf3e03b,
    shaft: 0xf3e03b,
};

const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

class Mapa3D {
    constructor(root) {
        this.root = root;
        this.canvasWrap = root.querySelector('.mapa-canvas');
        this.infoEl = root.querySelector('.mapa-info');
        this.searchEl = root.querySelector('.mapa-search');
        this.listEl = root.querySelector('.mapa-list');
        this.floorBtnsEl = root.querySelector('.mapa-floors');

        this.floorGroups = new Map();   // floorId -> {group, materials, labels, level}
        this.roomMeshes = [];           // klikateľné miestnosti
        this.rooms = [];                // položky pre vyhľadávanie (bez aliasov)
        this.selectedId = null;
        this.activeFloor = 'all';
        this.tween = null;

        this.initScene();
        this.buildBuilding();
        this.buildUi();
        this.bindPicking();
        this.resize();
        new ResizeObserver(() => this.resize()).observe(this.canvasWrap);
        this.renderer.setAnimationLoop(t => this.tick(t));

        const initial = root.dataset.miestnost || new URLSearchParams(location.search).get('miestnost');
        if (initial) this.select(initial); else this.showFloor('all', false);
    }

    // ───── SCÉNA ─────
    initScene() {
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
        this.camera.position.set(14, 20, 27);
        this.initTarget = new THREE.Vector3(0, -3, 0);

        this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.canvasWrap.appendChild(this.renderer.domElement);

        this.labelRenderer = new CSS2DRenderer();
        this.labelRenderer.domElement.className = 'mapa-labels';
        this.canvasWrap.appendChild(this.labelRenderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.maxPolarAngle = Math.PI * 0.48;
        this.controls.minDistance = 8;
        this.controls.maxDistance = 90;
        this.controls.target.copy(this.initTarget);

        this.scene.add(new THREE.HemisphereLight(0xffffff, 0x332255, 1.6));
        const sun = new THREE.DirectionalLight(0xffffff, 1.4);
        sun.position.set(15, 40, 20);
        this.scene.add(sun);
    }

    toWorld(px, py, off) {
        return [(px + off[0] - CENTER[0]) * SCALE, (py + off[1] - CENTER[1]) * SCALE];
    }

    rectToWorld(r, off) {
        const [x1, z1] = this.toWorld(r[0], r[1], off);
        const [x2, z2] = this.toWorld(r[2], r[3], off);
        return {x: (x1 + x2) / 2, z: (z1 + z2) / 2, w: Math.abs(x2 - x1), d: Math.abs(z2 - z1)};
    }

    mat(color, opts = {}) {
        return new THREE.MeshStandardMaterial({color, roughness: 0.8, transparent: true, ...opts});
    }

    // ───── BUDOVA ─────
    buildBuilding() {
        const stairsByLink = {};

        for (const floor of FLOORS) {
            const group = new THREE.Group();
            group.position.y = floor.level * FLOOR_GAP;
            const materials = [];
            const labels = [];
            const track = m => (materials.push(m), m);

            const slabMat = track(this.mat(COLORS.slab));
            const wallMat = track(this.mat(COLORS.wall));

            // podlaha + obvodové steny
            for (const r of floor.outline) {
                const b = this.rectToWorld(r, floor.offset);
                const slab = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.3, b.d), slabMat);
                slab.position.set(b.x, -0.15, b.z);
                group.add(slab);
            }
            this.addOutlineWalls(group, floor, wallMat);

            // miestnosti
            for (const room of floor.rooms) {
                const b = this.rectToWorld(room.rect, floor.offset);
                const named = !!room.id;
                const m = track(this.mat(named ? COLORS.room : COLORS.roomGeneric));
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.12, 0.12, b.d - 0.12), m);
                mesh.position.set(b.x, 0.06, b.z);
                group.add(mesh);

                const edges = new THREE.LineSegments(
                    new THREE.EdgesGeometry(new THREE.BoxGeometry(b.w, WALL_H * 0.6, b.d)),
                    track(new THREE.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.35})));
                edges.position.set(b.x, WALL_H * 0.3, b.z);
                group.add(edges);

                if (!named) continue;
                const id = room.alias || room.id;
                mesh.userData = {roomId: id, baseColor: COLORS.room};
                this.roomMeshes.push(mesh);

                if (!room.alias) {
                    this.rooms.push({...room, floor, center: new THREE.Vector3(b.x, group.position.y, b.z)});
                    const label = this.makeLabel(`<b>${room.num}</b><span> ${room.name}</span>`, 'mapa-label');
                    label.element.addEventListener('click', () => this.select(id));
                    label.position.set(b.x, WALL_H + 0.4, b.z);
                    group.add(label);
                    labels.push(label);
                }
            }

            // schody
            for (const s of floor.stairs) {
                const b = this.rectToWorld(s.rect, floor.offset);
                this.addStairs(group, b, s.dir, track(this.mat(COLORS.stairs)));
                (stairsByLink[s.link] ||= []).push({x: b.x, z: b.z, y: group.position.y});
            }

            // názov poschodia
            const ob = this.rectToWorld(floor.outline[0], floor.offset);
            const floorLabel = this.makeLabel(floor.name, 'mapa-floor-label');
            floorLabel.position.set(ob.x - ob.w / 2, 0.2, ob.z - ob.d / 2 - 0.6);
            group.add(floorLabel);
            labels.push(floorLabel);

            this.scene.add(group);
            this.floorGroups.set(floor.id, {group, materials, labels, level: floor.level});
        }

        // prepojenie schodov medzi poschodiami (zvislá šachta)
        this.shafts = [];
        for (const list of Object.values(stairsByLink)) {
            const ys = list.map(p => p.y);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            const {x, z} = list[0];
            const geo = new THREE.BoxGeometry(1.8, maxY - minY, 2.2);
            const m = new THREE.MeshBasicMaterial({color: COLORS.shaft, transparent: true, opacity: 0.08, depthWrite: false});
            const shaft = new THREE.Mesh(geo, m);
            shaft.position.set(x, (minY + maxY) / 2, z);
            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo),
                new THREE.LineDashedMaterial({color: COLORS.shaft, dashSize: 0.4, gapSize: 0.3, transparent: true, opacity: 0.7}));
            edges.computeLineDistances();
            shaft.add(edges);
            shaft.userData.levels = [minY / FLOOR_GAP, maxY / FLOOR_GAP];
            this.scene.add(shaft);
            this.shafts.push(shaft);
        }
    }

    addOutlineWalls(group, floor, mat) {
        // steny po obvode: hrany obrysových obdĺžnikov, ktoré nezdieľa iný obdĺžnik
        const rects = floor.outline;
        const inside = (px, py) => rects.some(r => px > r[0] && px < r[2] && py > r[1] && py < r[3]);
        for (const r of rects) {
            const edges = [
                [r[0], r[1], r[2], r[1], 0, -1], [r[0], r[3], r[2], r[3], 0, 1],
                [r[0], r[1], r[0], r[3], -1, 0], [r[2], r[1], r[2], r[3], 1, 0],
            ];
            for (const [x1, y1, x2, y2, nx, ny] of edges) {
                // rozdeľ hranu na úseky a vynechaj tie, ktoré susedia s iným obdĺžnikom
                const steps = 20;
                let start = null;
                for (let i = 0; i <= steps; i++) {
                    const t = i / steps;
                    const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
                    const exterior = i < steps && !inside(px + nx * 2 + (x2 - x1) / steps / 2, py + ny * 2 + (y2 - y1) / steps / 2);
                    if (exterior && start === null) start = t;
                    if ((!exterior || i === steps) && start !== null) {
                        const end = exterior ? 1 : t;
                        this.addWall(group, mat, floor.offset,
                            x1 + (x2 - x1) * start, y1 + (y2 - y1) * start,
                            x1 + (x2 - x1) * end, y1 + (y2 - y1) * end);
                        start = null;
                    }
                }
            }
        }
    }

    addWall(group, mat, off, x1, y1, x2, y2) {
        const [ax, az] = this.toWorld(x1, y1, off);
        const [bx, bz] = this.toWorld(x2, y2, off);
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) return;
        const horizontal = Math.abs(bz - az) < 1e-6;
        const geo = new THREE.BoxGeometry(horizontal ? len + WALL_T : WALL_T, WALL_H, horizontal ? WALL_T : len + WALL_T);
        const wall = new THREE.Mesh(geo, mat);
        wall.position.set((ax + bx) / 2, WALL_H / 2, (az + bz) / 2);
        group.add(wall);
    }

    addStairs(group, b, dir, mat) {
        const n = 6;
        const alongX = b.w > b.d;
        const len = alongX ? b.w : b.d;
        for (let i = 0; i < n; i++) {
            const h = 0.12 * (dir === 'up' ? i + 1 : n - i);
            const geo = alongX
                ? new THREE.BoxGeometry(len / n - 0.03, h, b.d - 0.15)
                : new THREE.BoxGeometry(b.w - 0.15, h, len / n - 0.03);
            const step = new THREE.Mesh(geo, mat);
            const p = -len / 2 + len / n * (i + 0.5);
            step.position.set(b.x + (alongX ? p : 0), h / 2, b.z + (alongX ? 0 : p));
            group.add(step);
        }
    }

    makeLabel(html, cls) {
        const el = document.createElement('div');
        el.className = cls;
        el.innerHTML = html;
        return new CSS2DObject(el);
    }

    // ───── UI ─────
    buildUi() {
        const order = [...this.rooms].sort((a, b) => a.num - b.num);

        const floorOptions = [{id: 'all', label: 'Všetko'}, ...FLOORS.map(f => ({id: f.id, label: f.shortName === '0' ? 'Prízemie' : f.name}))];
        for (const f of floorOptions) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = f.label;
            btn.dataset.floor = f.id;
            btn.addEventListener('click', () => {
                this.clearSelection();
                this.showFloor(f.id);
            });
            this.floorBtnsEl.appendChild(btn);
        }

        for (const room of order) {
            const li = document.createElement('li');
            li.dataset.id = room.id;
            li.dataset.search = norm(`${room.num} ${room.name} ${room.floor.name}`);
            li.innerHTML = `<span class="mapa-num">${room.num}</span><span>${room.name}</span><small>${room.floor.name}</small>`;
            li.addEventListener('click', () => this.select(room.id));
            this.listEl.appendChild(li);
        }

        this.searchEl.addEventListener('input', () => {
            const q = norm(this.searchEl.value.trim());
            for (const li of this.listEl.children) li.hidden = q && !li.dataset.search.includes(q);
        });
        this.searchEl.addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const first = [...this.listEl.children].find(li => !li.hidden);
            if (first) this.select(first.dataset.id);
        });
    }

    bindPicking() {
        const ray = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let down = null;
        const el = this.renderer.domElement;
        el.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
        el.addEventListener('pointerup', e => {
            if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
            const r = el.getBoundingClientRect();
            pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            ray.setFromCamera(pointer, this.camera);
            const hit = ray.intersectObjects(this.roomMeshes.filter(m => m.parent.visible && m.material.opacity > 0.5))[0];
            if (hit) this.select(hit.object.userData.roomId);
        });
        el.addEventListener('pointermove', e => {
            const r = el.getBoundingClientRect();
            pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            ray.setFromCamera(pointer, this.camera);
            const hit = ray.intersectObjects(this.roomMeshes.filter(m => m.parent.visible && m.material.opacity > 0.5))[0];
            el.style.cursor = hit ? 'pointer' : '';
        });
    }

    // ───── STAV ─────
    select(id) {
        const room = this.rooms.find(r => r.id === id);
        if (!room) return;
        this.selectedId = id;

        for (const m of this.roomMeshes) {
            const on = m.userData.roomId === id;
            m.material.color.setHex(on ? COLORS.highlight : m.userData.baseColor);
            m.scale.y = on ? 4 : 1;
            m.position.y = on ? 0.24 : 0.06;
        }
        for (const li of this.listEl.children) li.classList.toggle('active', li.dataset.id === id);
        for (const {labels} of this.floorGroups.values()) {
            for (const l of labels) l.element.classList.toggle('active', l.element.textContent === `${room.num} ${room.name}`);
        }

        this.infoEl.innerHTML = `<strong>${room.num} · ${room.name}</strong> <span>${room.floor.name}</span>` +
            (room.hint ? `<p>${room.hint}</p>` : '');
        this.infoEl.hidden = false;

        this.showFloor(room.floor.id, false);
        const t = room.center.clone();
        this.flyTo(t, t.clone().add(new THREE.Vector3(7, 20, 19)));
    }

    clearSelection() {
        this.selectedId = null;
        for (const m of this.roomMeshes) {
            m.material.color.setHex(m.userData.baseColor);
            m.scale.y = 1;
            m.position.y = 0.06;
        }
        for (const li of this.listEl.children) li.classList.remove('active');
        for (const {labels} of this.floorGroups.values()) labels.forEach(l => l.element.classList.remove('active'));
        this.infoEl.hidden = true;
    }

    showFloor(floorId, moveCamera = true) {
        this.activeFloor = floorId;
        // v prehľade všetkých poschodí zobraz pri miestnostiach len čísla
        this.root.classList.toggle('mapa-compact', floorId === 'all');
        for (const btn of this.floorBtnsEl.children) btn.classList.toggle('active', btn.dataset.floor === floorId);

        const activeLevel = floorId === 'all' ? null : this.floorGroups.get(floorId).level;
        for (const {group, materials, labels, level} of this.floorGroups.values()) {
            const focused = activeLevel === null || level === activeLevel;
            // poschodia nad vybraným sa skryjú, aby nezakrývali výhľad
            group.visible = activeLevel === null || level <= activeLevel;
            for (const m of materials) {
                const base = m.userData.baseOpacity ??= m.opacity;
                m.opacity = focused ? base : base * 0.12;
                m.depthWrite = focused;
            }
            for (const l of labels) l.visible = focused && group.visible;
        }
        for (const s of this.shafts) {
            const [lo, hi] = s.userData.levels;
            s.visible = activeLevel === null || (activeLevel >= lo && activeLevel <= hi);
        }

        if (!moveCamera) return;
        if (activeLevel === null) {
            this.flyTo(new THREE.Vector3(0, -3, 0), new THREE.Vector3(14, 20, 27));
        } else {
            const t = new THREE.Vector3(0, activeLevel * FLOOR_GAP, 0);
            this.flyTo(t, t.clone().add(new THREE.Vector3(8, 24, 22)));
        }
    }

    flyTo(target, position) {
        this.tween = {
            t0: performance.now(), dur: 700,
            fromT: this.controls.target.clone(), toT: target,
            fromP: this.camera.position.clone(), toP: position,
        };
    }

    tick(now) {
        if (this.tween) {
            const tw = this.tween;
            const k = Math.min(1, (now - tw.t0) / tw.dur);
            const e = 1 - Math.pow(1 - k, 3);
            this.controls.target.lerpVectors(tw.fromT, tw.toT, e);
            this.camera.position.lerpVectors(tw.fromP, tw.toP, e);
            if (k === 1) this.tween = null;
        }
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
        this.labelRenderer.render(this.scene, this.camera);
    }

    resize() {
        const w = this.canvasWrap.clientWidth, h = this.canvasWrap.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.labelRenderer.setSize(w, h);
    }
}

document.querySelectorAll('.mapa').forEach(el => new Mapa3D(el));
