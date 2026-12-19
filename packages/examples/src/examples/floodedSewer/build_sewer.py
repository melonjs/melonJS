"""
The flooded sewer of the "Flooded Sewer" example, built in Blender.

  blender -b --factory-startup --python build_sewer.py -- OUT_DIR export,pano

Models the sewer as a game level (metres, Z up, the channel along +Y): a
brick hall with walkways either side of a channel of glowing water, a bridge
across it, piers with lamps, a hideout at the far end and a round tunnel the
water drains into. Paints its textures with numpy, in a chunky, retro style,
places its lights (each with a Custom Distance, exported as the glTF light's
`range`), then:

- export:  OUT_DIR/sewer.glb, the whole scene, lights included
- pano:    OUT_DIR/pano.png, the 360 degree panorama the example reflects,
           rendered with Cycles from over the channel (saved as
           sewer_reflection.jpg, quality 82)
- preview: OUT_DIR/preview.png, a look down the hall

Everything in it is made here, with no outside asset (the lettering is
Blender's built-in font, Inter: see packages/examples/LICENSE.md).
"""
import bpy
import bmesh
import math
import os
import sys
import time
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
WHAT = argv[1] if len(argv) > 1 else "all"
TEX = os.path.join(OUT, "tex")
os.makedirs(TEX, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection
rng = np.random.default_rng(11)

# ─── dimensions ───────────────────────────────────────────────────
HALF_L = 16.0  # the hall runs y = -16 .. 16
W = 7.0  # its side walls, x = +-7
SPRING = 4.0  # where the walls meet the vault, above the walkways
CH = 3.0  # the channel, x = -3 .. 3; the walkways run from it to the walls
WATER_Z = -0.5
CH_BOTTOM = -1.5
TILE = 2.4  # a brick texture spans 2.4 m along the walls
WALL_UP = SPRING - WATER_Z  # the wall texture spans the water line to the vault
PIERS = [-12.0, -6.0, 0.0, 6.0, 12.0]
PIER_W = 0.8
PIER_D = 0.3
BRIDGE_Y = 3.0  # the bridge across the channel
BRIDGE_W = 2.0
ARCH_Z = 0.9  # the round tunnel in the far wall: its centre
ARCH_R = 2.7  # its radius
RING = 0.6  # the ring of bricks around it
RING_OUT = 0.15  # how far that ring stands out of the wall
TUN_END = 40.0
# street grates in the vault, over the walkways: where along, and the angle
# up the vault (from the right)
GRATES = [(-4.5, math.radians(130)), (8.5, math.radians(50))]
GRATE_A = math.radians(4)  # an opening's half angle
GRATE_Y = 0.6  # and half length
SHAFT_TOP = SPRING + W + 1.2


# ─── textures ─────────────────────────────────────────────────────
def vnoise(h, w, cy, cx):
	"""tileable value noise, cy x cx cells"""
	g = rng.random((cy, cx)).astype(np.float32)
	ys = (np.arange(h) + 0.5) * cy / h
	xs = (np.arange(w) + 0.5) * cx / w
	y0 = np.floor(ys).astype(int)
	x0 = np.floor(xs).astype(int)
	fy = ys - y0
	fx = xs - x0
	fy = (fy * fy * (3 - 2 * fy))[:, None]
	fx = (fx * fx * (3 - 2 * fx))[None, :]
	y0 %= cy
	x0 %= cx
	y1 = (y0 + 1) % cy
	x1 = (x0 + 1) % cx
	a = g[np.ix_(y0, x0)]
	b = g[np.ix_(y0, x1)]
	c = g[np.ix_(y1, x0)]
	d = g[np.ix_(y1, x1)]
	return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


def fbm(h, w, cy, cx, octaves=4, gain=0.5):
	out = np.zeros((h, w), np.float32)
	amp = 1.0
	tot = 0.0
	for o in range(octaves):
		f = 2**o
		out += amp * vnoise(h, w, min(cy * f, h), min(cx * f, w))
		tot += amp
		amp *= gain
	return out / tot


def worley(h, w, cy, cx):
	"""tileable cellular noise: how much nearer a pixel's nearest cell point
	is than the next one, in cells (0 on the border between two cells)"""
	pts = rng.random((cy, cx, 2)).astype(np.float32)
	gy = (np.arange(h, dtype=np.float32) + 0.5) * cy / h
	gx = (np.arange(w, dtype=np.float32) + 0.5) * cx / w
	py, px = np.meshgrid(gy, gx, indexing="ij")
	iy = np.floor(py).astype(int)
	ix = np.floor(px).astype(int)
	f1 = np.full((h, w), 9.0, np.float32)
	f2 = np.full((h, w), 9.0, np.float32)
	for oy in (-1, 0, 1):
		for ox in (-1, 0, 1):
			cyy = iy + oy
			cxx = ix + ox
			p = pts[cyy % cy, cxx % cx]
			d = np.hypot(cyy + p[..., 0] - py, cxx + p[..., 1] - px)
			f2 = np.where(d < f1, f1, np.minimum(f2, d))
			f1 = np.minimum(f1, d)
	return f2 - f1


def smooth(e0, e1, x):
	t = np.clip((x - e0) / (e1 - e0), 0, 1)
	return t * t * (3 - 2 * t)


def mix(a, b, t):
	t = np.asarray(t, np.float32)
	if t.ndim == 2:
		t = t[..., None]
	return a * (1 - t) + b * t


def normal_from_height(hm, strength):
	"""OpenGL-style tangent-space normal map (green toward the image top)"""
	dx = (np.roll(hm, -1, 1) - np.roll(hm, 1, 1)) * 0.5
	dy = (np.roll(hm, -1, 0) - np.roll(hm, 1, 0)) * 0.5
	nx = -dx * strength
	ny = dy * strength
	nz = np.ones_like(hm)
	ln = np.sqrt(nx * nx + ny * ny + nz * nz)
	return np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5


def normal_from_slope(hm, slope):
	"""a normal map whose average slope is `slope`, whatever the scale of hm"""
	dx = (np.roll(hm, -1, 1) - np.roll(hm, 1, 1)) * 0.5
	dy = (np.roll(hm, -1, 0) - np.roll(hm, 1, 0)) * 0.5
	rms = float(np.sqrt(np.mean(dx * dx + dy * dy)))
	return normal_from_height(hm, slope / max(rms, 1e-6))


def save(name, rgb, alpha=None):
	"""save a top-down float RGB array (display values) as a PNG, with an
	alpha channel when one is given"""
	h, w = rgb.shape[:2]
	img = bpy.data.images.new(name, w, h, alpha=alpha is not None)
	rgba = np.ones((h, w, 4), np.float32)
	rgba[..., :3] = np.clip(rgb, 0, 1)
	if alpha is not None:
		rgba[..., 3] = np.clip(alpha, 0, 1)
	img.pixels.foreach_set(rgba[::-1].ravel())
	path = os.path.join(TEX, name + ".png")
	img.filepath_raw = path
	img.file_format = "PNG"
	img.save()
	bpy.data.images.remove(img)
	return path


def col(*c):
	return np.array(c, np.float32)


def mr_map(rough, metal=None):
	"""a glTF metallic-roughness map: roughness in green, metal in blue"""
	metal = np.zeros_like(rough) if metal is None else metal
	return np.stack([np.ones_like(rough), rough, metal], -1)


def grid(h, w, along, up):
	"""metres across (from the left) and up (from the bottom row) of each
	pixel of an image `along` by `up` metres"""
	x = along * (np.arange(w, dtype=np.float32)[None, :] + 0.5) / w
	z = up * (1 - (np.arange(h, dtype=np.float32)[:, None] + 0.5) / h)
	return np.repeat(x, h, 0), np.repeat(z, w, 1)


def courses(x, z, along, course, length, joint, stagger=0.5):
	"""blocks laid in courses: where a pixel is in its block (lx, lz), how
	far it is from the block's edge (negative in a joint), and a random
	number per block. Tiles across when `along` is a whole number of
	blocks."""
	per = int(round(along / length))
	row = np.floor(z / course).astype(int)
	xs = (x + (row % 2) * length * stagger) % along
	k = np.floor(xs / length).astype(int)
	lx = xs - k * length
	lz = z - row * course
	edge = np.minimum(np.minimum(lx, length - lx), np.minimum(lz, course - lz)) - joint / 2
	rand = rng.random((row.max() + 2, per)).astype(np.float32)
	return lx, lz, edge, rand[row, k % per]


def paint_blocks(lx, lz, edge, rid, length, course, palette, mortar, bevel):
	"""blocks painted as a game paints them: a colour each from a palette,
	their edges lit from above (a light top edge, a dark bottom one), deep
	joints. Returns the colour, a height for the normal map, the joints."""
	h, w = edge.shape
	joint = edge < 0
	idx = (rid * len(palette)).astype(int) % len(palette)
	base = palette[idx] * (0.9 + 0.2 * ((rid * 7.31) % 1.0))[..., None]
	top = smooth(bevel, 0.0, course - lz)
	bottom = smooth(bevel, 0.0, lz)
	left = smooth(bevel, 0.0, lx)
	right = smooth(bevel, 0.0, length - lx)
	shade = 1 + 0.32 * top + 0.1 * left - 0.32 * bottom - 0.14 * right
	base = base * shade[..., None] * (0.92 + 0.16 * fbm(h, w, 6, 6, 3))[..., None]
	base = mix(base, mortar, joint.astype(np.float32))
	height = np.where(joint, 0.0, smooth(0.0, bevel, edge))
	return base, height, joint


# old bricks, cool and dusky: purple-browns and greys
BRICKS = np.array(
	[(0.36, 0.25, 0.24), (0.3, 0.23, 0.25), (0.4, 0.31, 0.27), (0.27, 0.24, 0.27), (0.44, 0.28, 0.22)],
	np.float32,
)
MORTAR = col(0.1, 0.09, 0.1)


def tex_wall():
	"""the walls: 2.4 m along by 4.5 m up, from the water line (the bottom
	row) to the vault (the top row): a band of slime where the water was,
	soot toward the vault"""
	Wd, Ht = 256, 512
	x, z = grid(Ht, Wd, TILE, WALL_UP)
	lx, lz, edge, rid = courses(x, z, TILE, 0.15, 0.4, 0.025)
	base, height, joint = paint_blocks(lx, lz, edge, rid, 0.4, 0.15, BRICKS, MORTAR, 0.035)
	# the slime band, its top edge a painted wave
	line = 0.95 + 0.12 * np.sin(x * 2 * math.pi / TILE * 3) + 0.06 * np.sin(x * 2 * math.pi / TILE * 7)
	slime = (z < line).astype(np.float32)
	base = mix(base, base * col(0.25, 0.55, 0.3) + col(0.0, 0.05, 0.0), slime * 0.85)
	# a darker band just above it
	tide = smooth(0.25, 0.0, z - line) * (1 - slime)
	base *= (1 - 0.35 * tide)[..., None]
	# soot toward the vault
	base *= (1 - 0.45 * smooth(2.8, 4.5, z))[..., None]
	rough = np.where(joint, 0.95, 0.8) * (1 - slime) + 0.25 * slime
	return (
		save("wall_col", base),
		save("wall_nrm", normal_from_height(height, 3.0)),
		save("wall_mr", mr_map(rough)),
	)


def tex_vault():
	"""the vault: 2.4 m square, tiling, the courses along the hall"""
	S = 256
	x, z = grid(S, S, TILE, TILE)
	lx, lz, edge, rid = courses(x, z, TILE, 0.15, 0.4, 0.025)
	base, height, _ = paint_blocks(lx, lz, edge, rid, 0.4, 0.15, BRICKS * 0.75, MORTAR, 0.035)
	return save("vault_col", base), save("vault_nrm", normal_from_height(height, 3.0))


def tex_ring():
	"""the ring of bricks around the tunnel mouth, on end, in two rings: 1.2 m
	around (tiling) by its 0.6 m depth, the inner edge on the bottom row.
	Paler than the walls, so the mouth stands out."""
	Wd, Ht = 512, 256
	u, v = grid(Ht, Wd, 1.2, RING)
	half = RING / 2
	outer = (v >= half).astype(int)
	us = (u + outer * 0.05) % 1.2
	k = np.floor(us / 0.1).astype(int)
	lx = us - k * 0.1
	lv = np.where(outer == 1, v - half, v)
	edge = np.minimum(np.minimum(lx, 0.1 - lx), np.minimum(lv, half - lv)) - 0.012
	rid = rng.random((2, 12)).astype(np.float32)[outer, k % 12]
	pale = np.array([(0.62, 0.56, 0.5), (0.56, 0.52, 0.5), (0.68, 0.6, 0.52), (0.52, 0.5, 0.5)], np.float32)
	base, height, _ = paint_blocks(lv, lx, edge, rid, half, 0.1, pale, MORTAR, 0.025)
	return save("ring_col", base), save("ring_nrm", normal_from_height(height, 3.0))


def tex_stone():
	"""dressed stone, for the piers and the ribs: 0.8 m across (a block's
	width) by 1.2 m (three courses), tiling up"""
	Wd, Ht = 128, 192
	x, z = grid(Ht, Wd, 0.8, 1.2)
	lx, lz, edge, rid = courses(x, z, 0.8, 0.4, 0.8, 0.02, stagger=0.0)
	stone = np.array([(0.46, 0.44, 0.47), (0.42, 0.41, 0.45), (0.5, 0.47, 0.47)], np.float32)
	base, height, _ = paint_blocks(lx, lz, edge, rid, 0.8, 0.4, stone, MORTAR, 0.05)
	return save("stone_col", base), save("stone_nrm", normal_from_height(height, 2.5))


def tex_walkway():
	"""a walkway, 4 m across (the columns: a hazard-striped kerb at the
	channel on the left, then flagstones) by 2 m along (the rows, tiling)"""
	Wd, Ht = 512, 256
	d, a = grid(Ht, Wd, 4.0, 2.0)
	kerb = d < 0.4
	# the kerb: yellow and black stripes
	stripe = ((d + a) % 0.5) < 0.25
	kerb_col = np.where(stripe[..., None], col(0.85, 0.66, 0.1), col(0.08, 0.08, 0.09))
	klz = a % 0.5
	kedge = np.minimum(np.minimum(d, 0.4 - d), np.minimum(klz, 0.5 - klz)) - 0.01
	# flagstones, 0.9 by 1 m, staggered
	fx = d - 0.4
	lx, lz, edge, rid = courses(a, fx, 2.0, 0.9, 1.0, 0.03)
	flags = np.array([(0.36, 0.34, 0.36), (0.32, 0.31, 0.34), (0.4, 0.37, 0.37)], np.float32)
	base, height, joint = paint_blocks(lx, lz, edge, rid, 1.0, 0.9, flags, MORTAR, 0.05)
	worn = fbm(Ht, Wd, 4, 8, 3)
	kerb_col = kerb_col * (0.8 + 0.3 * worn)[..., None]
	base = np.where(kerb[..., None], kerb_col, base)
	height = np.where(kerb, 0.2 + 0.8 * smooth(0, 0.03, kedge), height)
	# moss against the wall
	moss = smooth(3.4, 3.9, d + (worn - 0.5) * 0.4)
	base = mix(base, col(0.12, 0.22, 0.1), moss * 0.8)
	# puddles: a film of water, darker and glossy, the stones showing through
	p = fbm(Ht, Wd, 2, 4, 3)
	puddle = smooth(0.6, 0.63, p) * (d > 0.6) * (d < 3.3)
	base = mix(base, base * 0.72, puddle)
	rough = np.where(kerb, 0.6, 0.85) * (1 - puddle) + 0.06 * puddle
	return (
		save("walkway_col", base),
		save("walkway_nrm", normal_from_height(height, 3.0)),
		save("walkway_mr", mr_map(rough)),
	)


def tex_water():
	"""tileable ripples, broad and gentle (the image's height runs along the
	channel)"""
	S = 256
	swell = fbm(S, S, 5, 4, 3)
	chop = vnoise(S, S, 24, 24) * 0.2
	return save("water_nrm", normal_from_slope(swell + chop, 0.08))


def tex_veins():
	"""what glows in the water: a web of bright green veins, at two scales,
	tiling. Its alpha is its brightness."""
	S = 256
	big = smooth(0.09, 0.0, worley(S, S, 5, 5))
	small = smooth(0.12, 0.0, worley(S, S, 11, 11))
	glow = np.clip(big + small * 0.55, 0, 1) * (0.55 + 0.45 * fbm(S, S, 3, 3, 3))
	color = np.zeros((S, S, 3), np.float32) + col(0.45, 1.0, 0.3)
	return save("veins_col", color, glow)


def tex_churn():
	"""foam churned where sludge falls in, laid on a disc: around it the
	image's width (tiling), out from the middle its height (the middle on
	the bottom row), dense in the middle, fraying toward the rim"""
	S = 256
	v = 1 - (np.arange(S, dtype=np.float32)[:, None] + 0.5) / S
	v = np.repeat(v, S, 1)
	bubbles = np.maximum(smooth(0.16, 0.0, worley(S, S, 8, 20)), smooth(0.2, 0.0, worley(S, S, 16, 40)) * 0.85)
	density = smooth(1.0, 0.15, v + (fbm(S, S, 4, 8) - 0.5) * 0.5)
	alpha = np.clip(density * (bubbles * 0.8 + smooth(0.55, 0.95, density) * 0.6), 0, 0.92)
	alpha *= smooth(1.0, 0.8, v)
	color = np.zeros((S, S, 3), np.float32) + col(0.7, 1.0, 0.55)
	return save("churn_col", color, alpha)


def tex_stream():
	"""glowing sludge falling, across the sheet (the image's width) and down
	it (its height, tiling): streaks drawn out by the fall"""
	Wd, Ht = 128, 256
	u, _ = grid(Ht, Wd, 1.0, 1.0)
	streaks = vnoise(Ht, Wd, 3, 14) * 0.6 + vnoise(Ht, Wd, 6, 30) * 0.4
	edge = smooth(0.0, 0.2, u) * smooth(1.0, 0.8, u)
	alpha = np.clip((0.45 + smooth(0.35, 0.75, streaks) * 0.55) * edge, 0, 1)
	color = mix(np.zeros((Ht, Wd, 3), np.float32) + col(0.25, 0.85, 0.2), col(0.75, 1.0, 0.55), smooth(0.45, 0.8, streaks))
	return save("stream_col", color, alpha)


def tex_beam():
	"""a shaft of daylight, on each side of it: across a side (the image's
	width) and up it (its height, the grate at the top), brightest under the
	grate, fading to nothing at the floor, in rays and the shadows of the
	bars"""
	S = 128
	u, v = grid(S, S, 1.0, 1.0)
	rays = 0.55 + 0.45 * smooth(0.3, 0.8, vnoise(S, S, 2, 12))
	bars = 0.7 + 0.3 * smooth(-0.2, 0.6, np.cos(u * math.pi * 2 * 5))
	edge = smooth(0.0, 0.25, u) * smooth(1.0, 0.75, u)
	fall = smooth(0.0, 0.9, v) * smooth(1.0, 0.85, v)
	alpha = np.clip(rays * bars * edge * fall * 0.5, 0, 1)
	color = np.zeros((S, S, 3), np.float32) + col(0.7, 0.85, 1.0)
	return save("beam_col", color, alpha)


def tex_mist():
	"""mist over the water, lit green by it: soft, tiling"""
	S = 256
	m = fbm(S, S, 4, 4, 4)
	alpha = smooth(0.4, 0.8, m) * 0.28
	color = np.zeros((S, S, 3), np.float32) + col(0.45, 0.9, 0.4)
	return save("mist_col", color, alpha)


def tex_haze():
	"""the haze down the tunnel, on a disc across it: dense in the middle"""
	S = 128
	y, x = np.mgrid[0:S, 0:S].astype(np.float32)
	r = np.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2)
	alpha = smooth(1.0, 0.2, r) * (0.55 + 0.45 * fbm(S, S, 4, 4, 3)) * 0.8
	color = np.zeros((S, S, 3), np.float32) + col(0.3, 0.6, 0.35)
	return save("haze_col", color, alpha)


def tex_steel():
	"""riveted plates of painted iron, the paint flaking off rust: 1 m square"""
	S = 256
	x, z = grid(S, S, 1.0, 1.0)
	lx, lz, edge, rid = courses(x, z, 1.0, 0.5, 0.5, 0.012, stagger=0.0)
	paint = np.array([(0.2, 0.3, 0.3), (0.18, 0.27, 0.28)], np.float32)
	base, height, _ = paint_blocks(lx, lz, edge, rid, 0.5, 0.5, paint, col(0.05, 0.06, 0.06), 0.02)
	# rivets along each plate's edges
	ez = np.minimum(lz, 0.5 - lz)
	ex = np.minimum(lx, 0.5 - lx)
	along_z = ez < 0.045
	rv = np.where(along_z, (lx % 0.1) - 0.05, (lz % 0.1) - 0.05)
	ry = np.where(along_z, ez - 0.025, ex - 0.025)
	rivet = ((ez < 0.045) | (ex < 0.045)) & (np.hypot(rv, ry) < 0.012)
	base = np.where(rivet[..., None], col(0.42, 0.45, 0.44), base)
	height = np.where(rivet, 1.4, height)
	rust = smooth(0.62, 0.7, fbm(S, S, 5, 5, 3))
	base = mix(base, col(0.38, 0.17, 0.07), rust * 0.85)
	rough = 0.5 + 0.45 * rust
	return save("steel_col", base), save("steel_nrm", normal_from_height(height, 2.0)), save("steel_mr", mr_map(rough))


def tex_hazard():
	"""hazard paint: yellow and black stripes, worn, 1 m square"""
	S = 128
	x, z = grid(S, S, 1.0, 1.0)
	stripe = ((x + z) % 0.5) < 0.25
	base = np.where(stripe[..., None], col(0.88, 0.68, 0.1), col(0.07, 0.07, 0.08))
	worn = smooth(0.62, 0.7, fbm(S, S, 6, 6, 3))
	base = mix(base, col(0.35, 0.3, 0.27), worn * 0.8)
	return save("hazard_col", base)


def tex_grating():
	"""the bridge's deck: an iron grating, 1 m square, its holes cut out by
	its alpha"""
	S = 128
	x, z = grid(S, S, 1.0, 1.0)
	bar_a = (x % 0.125) < 0.03
	bar_b = (z % 0.33) < 0.035
	solid = bar_a | bar_b
	base = np.where(bar_a[..., None], col(0.32, 0.33, 0.33), col(0.22, 0.22, 0.23))
	base *= (0.85 + 0.3 * fbm(S, S, 6, 6, 3))[..., None]
	return save("grating_col", base, solid.astype(np.float32))


def tex_drum():
	"""a drum, around it (the image's width) and up it (its height): yellow,
	a black band with a warning trefoil, ribs"""
	Wd, Ht = 256, 128
	u, v = grid(Ht, Wd, 1.0, 1.0)
	base = np.zeros((Ht, Wd, 3), np.float32) + col(0.86, 0.66, 0.1)
	band = (v > 0.38) & (v < 0.62)
	base = np.where(band[..., None], col(0.06, 0.06, 0.06), base)
	for cu in (0.25, 0.75):
		dx = (u - cu) * 3.6
		dy = v - 0.5
		r = np.hypot(dx, dy)
		ang = np.arctan2(dy, dx)
		blade = (np.cos(3 * ang) > 0.35) & (r > 0.035) & (r < 0.1)
		dot = r < 0.025
		base = np.where(((blade | dot) & band)[..., None], col(0.9, 0.7, 0.1), base)
	ribs = (np.abs(v - 0.28) < 0.015) | (np.abs(v - 0.72) < 0.015)
	base = np.where(ribs[..., None], base * 0.6, base)
	worn = smooth(0.6, 0.7, fbm(Ht, Wd, 4, 8, 3))
	base = mix(base, col(0.36, 0.18, 0.08), worn * 0.8)
	return save("drum_col", base)


def tex_crate():
	"""a crate's side: planks inside a frame, 1 m square"""
	S = 128
	x, z = grid(S, S, 1.0, 1.0)
	frame = (np.minimum(x, 1 - x) < 0.1) | (np.minimum(z, 1 - z) < 0.1)
	diag = np.abs(x - z) < 0.07
	plank = np.floor(z / 0.2).astype(int)
	tone = rng.random(6).astype(np.float32)[plank % 6]
	wood = col(0.5, 0.33, 0.17) * (0.85 + 0.25 * tone)[..., None]
	grain = 0.9 + 0.2 * vnoise(S, S, 24, 3)
	base = wood * grain[..., None]
	base = np.where((frame | diag)[..., None], base * 1.2, base)
	seam = (z % 0.2) < 0.012
	base = np.where((seam & ~(frame | diag))[..., None], base * 0.4, base)
	height = np.where(frame | diag, 1.0, 0.5) - 0.4 * seam
	return save("crate_col", base), save("crate_nrm", normal_from_height(height, 2.0))


def tex_sign():
	"""a warning sign: a yellow triangle, black edged, with a "!" in it (its
	alpha cuts the triangle out)"""
	S = 128
	x, z = grid(S, S, 1.0, 1.0)
	inside = (z > 0.06) & (z < 0.94 - 1.75 * np.abs(x - 0.5))
	inner = (z > 0.13) & (z < 0.8 - 1.75 * np.abs(x - 0.5))
	mark = ((np.abs(x - 0.5) < 0.045) & (z > 0.33) & (z < 0.68)) | (np.hypot(x - 0.5, z - 0.22) < 0.05)
	base = np.where(inner[..., None], col(0.95, 0.75, 0.1), col(0.04, 0.04, 0.04))
	base = np.where(mark[..., None], col(0.04, 0.04, 0.04), base)
	return save("sign_col", base, inside.astype(np.float32))


def tex_concrete():
	S = 128
	n = fbm(S, S, 6, 6)
	base = col(0.27, 0.27, 0.29) * (0.75 + 0.45 * n)[..., None]
	return save("concrete_col", base), save("concrete_nrm", normal_from_height(fbm(S, S, 16, 16, 3), 3.0))


# ─── materials ────────────────────────────────────────────────────
GLOWING = []


def material(
	name,
	base=(0.8, 0.8, 0.8),
	base_tex=None,
	rough=0.5,
	metal=0.0,
	normal_tex=None,
	mr_tex=None,
	emit=None,
	emit_strength=1.0,
	blended=False,
	cutout=False,
	glow=None,
	two_sided=False,
):
	m = bpy.data.materials.new(name)
	try:
		m.use_nodes = True
	except Exception:
		pass
	# one-sided, but for a thin sheet seen from both sides
	m.use_backface_culling = not two_sided
	nt = m.node_tree
	bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
	bsdf.inputs["Base Color"].default_value = (*base, 1)
	bsdf.inputs["Roughness"].default_value = rough
	bsdf.inputs["Metallic"].default_value = metal
	if base_tex:
		t = nt.nodes.new("ShaderNodeTexImage")
		t.image = bpy.data.images.load(base_tex)
		nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
		if blended:
			# its alpha too: exported as alphaMode BLEND
			nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
			try:
				m.surface_render_method = "BLENDED"
			except Exception:
				m.blend_method = "BLEND"
		elif cutout:
			# its alpha, cut at a half: exported as alphaMode MASK
			cut = nt.nodes.new("ShaderNodeMath")
			cut.operation = "GREATER_THAN"
			cut.inputs[1].default_value = 0.5
			nt.links.new(t.outputs["Alpha"], cut.inputs[0])
			nt.links.new(cut.outputs[0], bsdf.inputs["Alpha"])
		if glow:
			# glowing in its own colour in Cycles, for the panorama; turned
			# off for the export, as the example draws it unlit (and not its
			# texture: that would export a second copy of it, without alpha)
			bsdf.inputs["Emission Color"].default_value = (*base, 1)
			bsdf.inputs["Emission Strength"].default_value = glow
			GLOWING.append(bsdf)
	if normal_tex:
		t = nt.nodes.new("ShaderNodeTexImage")
		t.image = bpy.data.images.load(normal_tex)
		t.image.colorspace_settings.name = "Non-Color"
		nm = nt.nodes.new("ShaderNodeNormalMap")
		nt.links.new(t.outputs["Color"], nm.inputs["Color"])
		nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
	if mr_tex:
		t = nt.nodes.new("ShaderNodeTexImage")
		t.image = bpy.data.images.load(mr_tex)
		t.image.colorspace_settings.name = "Non-Color"
		sep = nt.nodes.new("ShaderNodeSeparateColor")
		nt.links.new(t.outputs["Color"], sep.inputs["Color"])
		nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
		nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
	if emit:
		bsdf.inputs["Emission Color"].default_value = (*emit, 1)
		bsdf.inputs["Emission Strength"].default_value = emit_strength
	return m


# ─── geometry ─────────────────────────────────────────────────────
class MB:
	"""collects polygons, each with its own corners and UVs"""

	def __init__(self):
		self.v = []
		self.f = []
		self.uv = []

	def poly(self, pts, uvs, facing=None):
		"""a polygon; turned to face `facing` when one is given"""
		pts = [Vector(p) for p in pts]
		if facing is not None:
			n = (pts[1] - pts[0]).cross(pts[-1] - pts[0])
			if n.length < 1e-12:
				n = (pts[2] - pts[1]).cross(pts[0] - pts[1])
			if n.dot(Vector(facing)) < 0:
				pts = pts[::-1]
				uvs = uvs[::-1]
		i = len(self.v)
		self.v += [tuple(p) for p in pts]
		self.f.append(tuple(range(i, i + len(pts))))
		self.uv += list(uvs)

	def add(self, other, matrix=None):
		"""take in another builder's polygons, moved by `matrix`"""
		off = len(self.v)
		self.v += [tuple(matrix @ Vector(v)) if matrix else v for v in other.v]
		self.f += [tuple(i + off for i in f) for f in other.f]
		self.uv += other.uv

	def rect(self, c, n, v, w, h, uv_fn):
		"""a w x h rectangle at c facing n, v its up"""
		c, n, v = Vector(c), Vector(n), Vector(v)
		u = v.cross(n)
		pts = [
			c - u * (w / 2) - v * (h / 2),
			c + u * (w / 2) - v * (h / 2),
			c + u * (w / 2) + v * (h / 2),
			c - u * (w / 2) + v * (h / 2),
		]
		self.poly(pts, [uv_fn(p, n) for p in pts])

	def box(self, c, s, scale=1.0, matrix=None, uv=None):
		"""a box: each face mapped along its two axes, `scale` metres to a
		texture, or the whole texture on each face (uv="face")"""
		cx, cy, cz = c
		sx, sy, sz = s
		fn = face_uv(c, s) if uv == "face" else box_uv(scale)
		start = len(self.v)
		self.rect((cx + sx / 2, cy, cz), (1, 0, 0), (0, 0, 1), sy, sz, fn)
		self.rect((cx - sx / 2, cy, cz), (-1, 0, 0), (0, 0, 1), sy, sz, fn)
		self.rect((cx, cy + sy / 2, cz), (0, 1, 0), (0, 0, 1), sx, sz, fn)
		self.rect((cx, cy - sy / 2, cz), (0, -1, 0), (0, 0, 1), sx, sz, fn)
		self.rect((cx, cy, cz + sz / 2), (0, 0, 1), (0, 1, 0), sx, sy, fn)
		self.rect((cx, cy, cz - sz / 2), (0, 0, -1), (0, 1, 0), sx, sy, fn)
		if matrix is not None:
			for i in range(start, len(self.v)):
				self.v[i] = tuple(matrix @ Vector(self.v[i]))

	def tube(self, p0, p1, r, sides=12, uv_scale=1.0, inward=False, caps=False, uv_around=False):
		"""a cylinder from p0 to p1, open unless `caps`; `uv_around` maps the
		texture once around it, and once along it"""
		p0, p1 = Vector(p0), Vector(p1)
		axis = p1 - p0
		length = axis.length
		d = axis.normalized()
		a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
		e1 = d.cross(a).normalized()
		e2 = d.cross(e1)
		ring = []
		for k in range(sides + 1):
			t = 2 * math.pi * k / sides
			ring.append((e1 * math.cos(t) + e2 * math.sin(t), k / sides))
		circ = 1.0 if uv_around else 2 * math.pi * r / uv_scale
		vlen = 1.0 if uv_around else length / uv_scale
		for k in range(sides):
			(n0, s0), (n1, s1) = ring[k], ring[k + 1]
			pts = [p0 + n0 * r, p0 + n1 * r, p1 + n1 * r, p1 + n0 * r]
			uvs = [(s0 * circ, 0), (s1 * circ, 0), (s1 * circ, vlen), (s0 * circ, vlen)]
			out = n0 + n1
			self.poly(pts, uvs, facing=-out if inward else out)
		if caps:
			for p, n in ((p0, -d), (p1, d)):
				pts = [p + rn * r for rn, _ in ring[:-1]]
				# the caps take a dark corner of the texture
				self.poly(pts, [(0.5, 0.02) for _ in pts], facing=n)

	def build(self, name, mat, smooth_shade=False):
		me = bpy.data.meshes.new(name)
		me.from_pydata(self.v, [], self.f)
		me.update()
		uvl = me.uv_layers.new(name="UVMap")
		for loop in me.loops:
			uvl.data[loop.index].uv = self.uv[loop.vertex_index]
		if smooth_shade:
			# merge the shared corners, so the shading runs smooth across
			bm = bmesh.new()
			bm.from_mesh(me)
			bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
			bm.to_mesh(me)
			bm.free()
			for p in me.polygons:
				p.use_smooth = True
		ob = bpy.data.objects.new(name, me)
		coll.objects.link(ob)
		me.materials.append(mat)
		return ob


def box_uv(scale):
	def fn(p, n):
		ax = max(range(3), key=lambda i: abs(n[i]))
		if ax == 0:
			return (p.y / scale, p.z / scale)
		if ax == 1:
			return (p.x / scale, p.z / scale)
		return (p.x / scale, p.y / scale)

	return fn


def face_uv(c, size):
	"""the whole texture on each face of a box of this size, about c"""
	cx, cy, cz = c
	sx, sy, sz = size

	def fn(p, n):
		ax = max(range(3), key=lambda i: abs(n[i]))
		if ax == 0:
			return ((p.y - cy) / sy + 0.5, (p.z - cz) / sz + 0.5)
		if ax == 1:
			return ((p.x - cx) / sx + 0.5, (p.z - cz) / sz + 0.5)
		return ((p.x - cx) / sx + 0.5, (p.y - cy) / sy + 0.5)

	return fn


def join(objs, name):
	"""one object of several (each keeps its own shading)"""
	bpy.ops.object.select_all(action="DESELECT")
	for o in objs:
		o.select_set(True)
	bpy.context.view_layer.objects.active = objs[0]
	bpy.ops.object.join()
	objs[0].name = name
	objs[0].data.name = name
	return objs[0]


def text_mesh(name, body, size, mat, matrix, extrude=0.006, offset=0.0):
	cu = bpy.data.curves.new(name, type="FONT")
	cu.body = body
	cu.size = size
	cu.extrude = extrude
	cu.align_x = "CENTER"
	cu.align_y = "CENTER"
	cu.resolution_u = 3
	try:
		cu.offset = offset
	except Exception as e:
		print("no text offset:", e)
	ob = bpy.data.objects.new(name + "_curve", cu)
	coll.objects.link(ob)
	ob.matrix_world = matrix
	bpy.context.view_layer.update()
	dg = bpy.context.evaluated_depsgraph_get()
	me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
	mo = bpy.data.objects.new(name, me)
	coll.objects.link(mo)
	mo.matrix_world = matrix
	me.materials.clear()
	me.materials.append(mat)
	bpy.data.objects.remove(ob)
	# flat UVs so every exported primitive has them
	uvl = me.uv_layers.new(name="UVMap")
	for loop in me.loops:
		co = me.vertices[loop.vertex_index].co
		uvl.data[loop.index].uv = (co.x, co.y)
	return mo


def side_wall_text(y, z, side, tilt=0.0, out=0.02):
	"""a text matrix on the side wall at x = side * W, reading left to right
	for someone facing that wall"""
	if side > 0:
		rot = Matrix(((0, 0, -1), (-1, 0, 0), (0, 1, 0)))
	else:
		rot = Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0)))
	m = (rot @ Matrix.Rotation(tilt, 3, "Z")).to_4x4()
	m.translation = Vector((side * (W - out), y, z))
	return m


def far_wall_text(x, z, tilt=0.0, out=0.02):
	"""a text matrix on the far wall (y = HALF_L), facing down the hall"""
	m = Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Rotation(tilt, 4, "Z")
	m.translation = Vector((x, HALF_L - out, z))
	return m


def point_light(name, loc, color, power, reach, radius=0.1):
	ld = bpy.data.lights.new(name, type="POINT")
	ld.color = color
	ld.energy = power
	ld.shadow_soft_size = radius
	# exported as the glTF light's range: how far it reaches in the engine
	ld.use_custom_distance = True
	ld.cutoff_distance = reach
	ob = bpy.data.objects.new(name, ld)
	coll.objects.link(ob)
	ob.location = loc
	return ob


def spot_light(name, loc, color, power, reach, angle, blend):
	"""a spot pointing straight down"""
	ld = bpy.data.lights.new(name, type="SPOT")
	ld.color = color
	ld.energy = power
	ld.spot_size = angle
	ld.spot_blend = blend
	ld.shadow_soft_size = 0.3
	ld.use_custom_distance = True
	ld.cutoff_distance = reach
	ob = bpy.data.objects.new(name, ld)
	coll.objects.link(ob)
	ob.location = loc
	return ob


def boundary_hit(origin, angle, polygon):
	"""where a ray from origin at angle first leaves a polygon (x, z)"""
	ox, oz = origin
	dx, dz = math.cos(angle), math.sin(angle)
	best = None
	for i in range(len(polygon)):
		ax, az = polygon[i]
		bx, bz = polygon[(i + 1) % len(polygon)]
		ex, ez = bx - ax, bz - az
		den = dx * ez - dz * ex
		if abs(den) < 1e-12:
			continue
		t = ((ax - ox) * ez - (az - oz) * ex) / den
		s = ((ax - ox) * dz - (az - oz) * dx) / den
		if t > 1e-9 and -1e-9 <= s <= 1 + 1e-9 and (best is None or t < best):
			best = t
	return (ox + dx * best, oz + dz * best)


# the cross-section below the vault: the channel, the walkways, the walls
SECTION = [
	(-CH, CH_BOTTOM),
	(CH, CH_BOTTOM),
	(CH, 0.0),
	(W, 0.0),
	(W, SPRING),
	(-W, SPRING),
	(-W, 0.0),
	(-CH, 0.0),
]


def wall_uv(along, z):
	return (along / TILE, (z - WATER_Z) / WALL_UP)


def build():
	t0 = time.time()
	wall = tex_wall()
	vault = tex_vault()
	ring = tex_ring()
	stone = tex_stone()
	walkway = tex_walkway()
	water = tex_water()
	veins = tex_veins()
	churn = tex_churn()
	stream_t = tex_stream()
	beam = tex_beam()
	mist = tex_mist()
	haze = tex_haze()
	steel = tex_steel()
	hazard = tex_hazard()
	grating = tex_grating()
	drum = tex_drum()
	crate = tex_crate()
	sign = tex_sign()
	concrete = tex_concrete()
	print(f"textures {time.time() - t0:.1f}s")

	M = {
		"wall": material("Brick", base_tex=wall[0], normal_tex=wall[1], mr_tex=wall[2]),
		"vault": material("Vault", base_tex=vault[0], normal_tex=vault[1], rough=0.85),
		"ring": material("Ring", base_tex=ring[0], normal_tex=ring[1], rough=0.8),
		"stone": material("Stone", base_tex=stone[0], normal_tex=stone[1], rough=0.8),
		"walkway": material("Walkway", base_tex=walkway[0], normal_tex=walkway[1], mr_tex=walkway[2]),
		# radioactive: dark, glossy, glowing green from within
		"water": material(
			"Water", base=(0.04, 0.16, 0.06), rough=0.1, metal=0.5, normal_tex=water, emit=(0.05, 0.34, 0.07), emit_strength=1.0
		),
		"veins": material("Veins", base=(0.45, 1.0, 0.3), base_tex=veins, blended=True, glow=4.0),
		"churn": material("Churn", base_tex=churn, rough=0.9, blended=True),
		"stream": material("Stream", base=(0.4, 1.0, 0.3), base_tex=stream_t, blended=True, glow=3.0, two_sided=True),
		"beam": material("Beam", base=(0.7, 0.85, 1.0), base_tex=beam, blended=True, glow=3.0, two_sided=True),
		"mist": material("Mist", base=(0.45, 0.9, 0.4), base_tex=mist, blended=True, glow=0.5, two_sided=True),
		"haze": material("Haze", base=(0.3, 0.6, 0.35), base_tex=haze, blended=True, glow=0.8),
		"steel": material("Steel", base_tex=steel[0], normal_tex=steel[1], mr_tex=steel[2]),
		"hazard": material("Hazard", base_tex=hazard, rough=0.6),
		"grating": material("Grating", base_tex=grating, rough=0.6, metal=0.5, cutout=True, two_sided=True),
		"drum": material("Drum", base_tex=drum, rough=0.5, metal=0.3),
		"crate": material("Crate", base_tex=crate[0], normal_tex=crate[1], rough=0.85),
		"sign": material("Sign", base_tex=sign, rough=0.5, cutout=True),
		"concrete": material("Concrete", base_tex=concrete[0], normal_tex=concrete[1], rough=0.95),
		"pipe": material("Pipe", base=(0.25, 0.16, 0.12), rough=0.6, metal=0.4),
		"pipe_green": material("PipeGreen", base=(0.12, 0.28, 0.2), rough=0.5, metal=0.3),
		"iron": material("Iron", base=(0.07, 0.07, 0.08), rough=0.55, metal=0.6),
		"daylight": material("Daylight", base=(0.8, 0.9, 1.0), emit=(0.75, 0.88, 1.0), emit_strength=5.0),
		"housing": material("Housing", base=(0.1, 0.09, 0.08), rough=0.5, metal=0.7),
		"bulb": material("Bulb", base=(1.0, 0.8, 0.5), emit=(1.0, 0.62, 0.28), emit_strength=8.0),
		"ooze": material("Ooze", base=(0.25, 0.9, 0.1), emit=(0.3, 1.0, 0.15), emit_strength=3.0),
		"warm": material("WarmBulb", base=(1, 0.8, 0.5), emit=(1.0, 0.7, 0.35), emit_strength=8.0),
		"couch": material("Couch", base=(0.55, 0.12, 0.1), rough=1.0),
		"rug": material("Rug", base=(0.24, 0.12, 0.2), rough=1.0),
		"tv": material("TV", base=(0.05, 0.05, 0.05), rough=0.5),
		"screen": material("Screen", base=(0.2, 0.4, 0.6), emit=(0.35, 0.7, 1.0), emit_strength=2.5),
		"cardboard": material("Cardboard", base=(0.62, 0.45, 0.25), rough=0.95),
		"red": material("Red", base=(0.75, 0.08, 0.06), rough=0.5),
		"white": material("White", base=(0.8, 0.82, 0.8), rough=0.4),
		"spray_red": material("SprayRed", base=(0.85, 0.07, 0.07), rough=0.6),
		"spray_cyan": material("SprayCyan", base=(0.05, 0.75, 0.85), rough=0.6),
		"spray_yellow": material("SprayYellow", base=(0.98, 0.78, 0.05), rough=0.6),
		"ink": material("Ink", base=(0.01, 0.01, 0.01), rough=0.7),
		"black": material("Dark", base=(0.003, 0.004, 0.004), rough=1.0),
	}

	# ── walls: the sides, the channel's sides, the two ends below the vault
	mb = MB()
	for side in (1, -1):
		mb.rect((side * W, 0, SPRING / 2), (-side, 0, 0), (0, 0, 1), 2 * HALF_L, SPRING, lambda p, n, side=side: wall_uv(-side * p.y, p.z))
		mb.rect((side * CH, 0, CH_BOTTOM / 2), (-side, 0, 0), (0, 0, 1), 2 * HALF_L, -CH_BOTTOM, lambda p, n, side=side: wall_uv(-side * p.y, p.z))
	# the near end: solid
	pts = [(x, -HALF_L, z) for x, z in SECTION]
	mb.poly(pts, [wall_uv(p[0], p[2]) for p in pts], facing=(0, 1, 0))
	# the far end: around the tunnel mouth, in quads from its rim out to the
	# section's edge, through each corner of it
	angles = sorted(set([2 * math.pi * k / 96 for k in range(96)] + [math.atan2(z - ARCH_Z, x) % (2 * math.pi) for x, z in SECTION]))
	angles.append(angles[0] + 2 * math.pi)
	for a0, a1 in zip(angles[:-1], angles[1:]):
		r0 = (ARCH_R * math.cos(a0), ARCH_Z + ARCH_R * math.sin(a0))
		r1 = (ARCH_R * math.cos(a1), ARCH_Z + ARCH_R * math.sin(a1))
		b0 = boundary_hit((0, ARCH_Z), a0, SECTION)
		b1 = boundary_hit((0, ARCH_Z), a1, SECTION)
		pts = [(r0[0], HALF_L, r0[1]), (r1[0], HALF_L, r1[1]), (b1[0], HALF_L, b1[1]), (b0[0], HALF_L, b0[1])]
		mb.poly(pts, [wall_uv(-p[0], p[2]) for p in pts], facing=(0, -1, 0))
	mb.build("Walls", M["wall"])

	# ── the vault: a half circle over the walls, open under each grate
	na, ny = 72, int(2 * HALF_L / 0.6)
	dy = 2 * HALF_L / ny
	bm = bmesh.new()
	uvl = bm.loops.layers.uv.new("UVMap")
	verts = {}

	def vert(i, j):
		if (i, j) not in verts:
			a = math.pi * i / na
			verts[(i, j)] = bm.verts.new((W * math.cos(a), -HALF_L + dy * j, SPRING + W * math.sin(a)))
		return verts[(i, j)]

	for i in range(na):
		for j in range(ny):
			ac = math.pi * (i + 0.5) / na
			yc = -HALF_L + dy * (j + 0.5)
			if any(abs(ac - ga) < GRATE_A and abs(yc - gy) < GRATE_Y for gy, ga in GRATES):
				continue
			f = bm.faces.new((vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)))
			for loop in f.loops:
				co = loop.vert.co
				a = math.atan2(co.z - SPRING, co.x)
				# up from the springing on either side, meeting at the crown
				loop[uvl].uv = (co.y / TILE, (math.pi / 2 - abs(a - math.pi / 2)) * W / TILE)
	me = bpy.data.meshes.new("Vault")
	bm.to_mesh(me)
	bm.free()
	for p in me.polygons:
		p.use_smooth = True
	vault_ob = bpy.data.objects.new("Vault", me)
	coll.objects.link(vault_ob)
	me.materials.append(M["vault"])
	mb = MB()
	for end in (1, -1):
		pts = [(W * math.cos(a), end * HALF_L, SPRING + W * math.sin(a)) for a in [math.pi * k / na for k in range(na + 1)]]
		mb.poly(pts, [(p[0] / TILE, (p[2] - SPRING) / TILE) for p in pts], facing=(0, -end, 0))
	join([vault_ob, mb.build("Lunettes", M["vault"])], "Vault")

	# ── piers on the walls, ribs over the vault, a string course between
	flat = MB()
	curved = MB()
	ri = W - PIER_D
	for py in PIERS:
		ya, yb = py - PIER_W / 2, py + PIER_W / 2
		for side in (1, -1):
			x0, x1 = side * ri, side * W
			flat.poly([(x0, ya, 0), (x0, yb, 0), (x0, yb, SPRING), (x0, ya, SPRING)], [(0, 0), (1, 0), (1, SPRING / 1.2), (0, SPRING / 1.2)], facing=(-side, 0, 0))
			for y, f in ((ya, -1), (yb, 1)):
				flat.poly([(x0, y, 0), (x1, y, 0), (x1, y, SPRING), (x0, y, SPRING)], [(0, 0), (PIER_D / 0.8, 0), (PIER_D / 0.8, SPRING / 1.2), (0, SPRING / 1.2)], facing=(0, f, 0))
		for k in range(na):
			a0, a1 = math.pi * k / na, math.pi * (k + 1) / na
			v0 = (SPRING + ri * a0) / 1.2
			v1 = (SPRING + ri * a1) / 1.2
			p = lambda r, a, y: (r * math.cos(a), y, SPRING + r * math.sin(a))
			curved.poly(
				[p(ri, a0, ya), p(ri, a0, yb), p(ri, a1, yb), p(ri, a1, ya)],
				[(0, v0), (1, v0), (1, v1), (0, v1)],
				facing=(-math.cos(a0 + math.pi / na), 0, -math.sin(a0 + math.pi / na)),
			)
			for y, f in ((ya, -1), (yb, 1)):
				flat.poly([p(ri, a0, y), p(W, a0, y), p(W, a1, y), p(ri, a1, y)], [(0, v0), (PIER_D / 0.8, v0), (PIER_D / 0.8, v1), (0, v1)], facing=(0, f, 0))
	for side in (1, -1):
		x0 = side * (W - 0.18)
		flat.poly([(x0, -HALF_L, 3.85), (x0, HALF_L, 3.85), (x0, HALF_L, 4.15), (x0, -HALF_L, 4.15)], [(-HALF_L / 0.8, 0), (HALF_L / 0.8, 0), (HALF_L / 0.8, 0.25), (-HALF_L / 0.8, 0.25)], facing=(-side, 0, 0))
		for z, f in ((3.85, -1), (4.15, 1)):
			flat.poly([(x0, -HALF_L, z), (x0, HALF_L, z), (side * W, HALF_L, z), (side * W, -HALF_L, z)], [(-HALF_L / 0.8, 0), (HALF_L / 0.8, 0), (HALF_L / 0.8, 0.2), (-HALF_L / 0.8, 0.2)], facing=(0, 0, f))
	join([flat.build("Piers", M["stone"]), curved.build("Ribs", M["stone"], smooth_shade=True)], "Piers")

	# ── the walkways
	mb = MB()
	for side in (1, -1):
		mb.rect((side * (CH + W) / 2, 0, 0), (0, 0, 1), (0, 1, 0), W - CH, 2 * HALF_L, lambda p, n: ((abs(p.x) - CH) / 4.0, p.y / 2.0))
	mb.build("Walkways", M["walkway"])

	# ── the tunnel mouth: its ring, standing out of the wall, and the
	# tunnel behind it, into the dark
	ring_m = MB()
	ring_edge = MB()
	tun = MB()
	segs = 96
	yf = HALF_L - RING_OUT
	ro = ARCH_R + RING
	for k in range(segs):
		a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
		c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
		u0 = ARCH_R * a0 / 1.2
		u1 = ARCH_R * a1 / 1.2
		ring_m.poly(
			[(ARCH_R * c0, yf, ARCH_Z + ARCH_R * s0), (ARCH_R * c1, yf, ARCH_Z + ARCH_R * s1), (ro * c1, yf, ARCH_Z + ro * s1), (ro * c0, yf, ARCH_Z + ro * s0)],
			[(u0, 0), (u1, 0), (u1, 1), (u0, 1)],
			facing=(0, -1, 0),
		)
		for r, f in ((ro, 1), (ARCH_R, -1)):
			ring_edge.poly(
				[(r * c0, yf, ARCH_Z + r * s0), (r * c1, yf, ARCH_Z + r * s1), (r * c1, HALF_L, ARCH_Z + r * s1), (r * c0, HALF_L, ARCH_Z + r * s0)],
				[(u0, 0), (u1, 0), (u1, RING_OUT / RING), (u0, RING_OUT / RING)],
				facing=(f * (c0 + c1), 0, f * (s0 + s1)),
			)
		if ARCH_Z + ARCH_R * min(s0, s1) < WATER_Z - 0.3:
			continue
		tun.poly(
			[(ARCH_R * c0, HALF_L, ARCH_Z + ARCH_R * s0), (ARCH_R * c1, HALF_L, ARCH_Z + ARCH_R * s1), (ARCH_R * c1, TUN_END, ARCH_Z + ARCH_R * s1), (ARCH_R * c0, TUN_END, ARCH_Z + ARCH_R * s0)],
			[(HALF_L / TILE, ARCH_R * a0 / TILE), (HALF_L / TILE, ARCH_R * a1 / TILE), (TUN_END / TILE, ARCH_R * a1 / TILE), (TUN_END / TILE, ARCH_R * a0 / TILE)],
			facing=(-(c0 + c1), 0, -(s0 + s1)),
		)
	join([ring_m.build("Ring", M["ring"]), ring_edge.build("RingEdge", M["ring"], smooth_shade=True)], "Ring")
	tun.build("Tunnel", M["vault"], smooth_shade=True)
	end = MB()
	end.rect((0, TUN_END, ARCH_Z), (0, -1, 0), (0, 0, 1), 2 * ARCH_R, 2 * ARCH_R, box_uv(1))
	end.build("TunnelEnd", M["black"])
	for i, y in enumerate((23.0, 30.0)):
		hz = MB()
		hz.rect((0, y, ARCH_Z - 0.2), (0, -1, 0), (0, 0, 1), 2 * ARCH_R, 2 * ARCH_R, lambda p, n: ((p.x + ARCH_R) / (2 * ARCH_R), (p.z - ARCH_Z + 0.2 + ARCH_R) / (2 * ARCH_R)))
		hz.build(f"Haze{i}", M["haze"])

	# ── the water, in the hall and on into the tunnel; the veins glowing in
	# it, laid on it; a thin mist over it
	half_chord = math.sqrt(ARCH_R**2 - (ARCH_Z - WATER_Z) ** 2)
	mb = MB()
	water_uv = lambda p, n: (p.x / 3.0, p.y / 3.0)
	mb.rect((0, 0, WATER_Z), (0, 0, 1), (0, 1, 0), 2 * CH, 2 * HALF_L, water_uv)
	mb.rect((0, (HALF_L + TUN_END) / 2, WATER_Z), (0, 0, 1), (0, 1, 0), 2 * half_chord, TUN_END - HALF_L, water_uv)
	mb.build("Water", M["water"])
	mb = MB()
	veins_uv = lambda p, n: (p.x / 4.0, p.y / 4.0)
	mb.rect((0, 0, WATER_Z), (0, 0, 1), (0, 1, 0), 2 * CH, 2 * HALF_L, veins_uv)
	mb.rect((0, (HALF_L + TUN_END) / 2, WATER_Z), (0, 0, 1), (0, 1, 0), 2 * half_chord, TUN_END - HALF_L, veins_uv)
	mb.build("Veins", M["veins"])
	mb = MB()
	mb.rect((0, 4.0, WATER_Z + 0.3), (0, 0, 1), (0, 1, 0), 2 * CH, 2 * HALF_L + 8, lambda p, n: (p.x / 6.0, p.y / 6.0))
	mb.build("Mist", M["mist"])
	# the water's glow, thrown on the walls, the piers and the bridge: green
	# lights just over it, which the example sways
	for i, y in enumerate((-11.0, -3.5, 4.0, 11.5)):
		point_light(f"Glow{i}", (0, y, WATER_Z + 0.4), (0.35, 1.0, 0.3), 260, 8.0, 1.0)

	# ── the bridge across the channel: a grating on two beams, hazard
	# striped, with railings
	by0, by1 = BRIDGE_Y - BRIDGE_W / 2, BRIDGE_Y + BRIDGE_W / 2
	deck = MB()
	deck.rect((0, BRIDGE_Y, -0.02), (0, 0, 1), (0, 1, 0), 2 * CH + 0.4, BRIDGE_W, box_uv(1.0))
	deck.build("BridgeDeck", M["grating"])
	beams = MB()
	for y in (by0 + 0.08, by1 - 0.08):
		beams.box((0, y, -0.2), (2 * CH + 0.6, 0.16, 0.34), 1.0)
	for x in (-CH - 0.15, CH + 0.15):
		beams.box((x, BRIDGE_Y, -0.06), (0.3, BRIDGE_W, 0.08), 1.0)
	rails = MB()
	for y in (by0 + 0.05, by1 - 0.05):
		for x in (-CH, -CH / 3, CH / 3, CH):
			rails.box((x, y, 0.55), (0.06, 0.06, 1.1))
		for z in (0.55, 1.08):
			rails.tube((-CH, y, z), (CH, y, z), 0.03, 8, 0.5)
	beams.add(rails)
	beams.build("Bridge", M["hazard"])

	# ── railings along the walkways (but at the bridge)
	rail = MB()
	for side in (1, -1):
		x = side * (CH + 0.12)
		y = -HALF_L + 0.8
		while y < HALF_L - 0.3:
			if not (by0 - 0.2 < y < by1 + 0.2):
				rail.box((x, y, 0.55), (0.06, 0.06, 1.1))
			y += 2.0
		for y0, y1 in ((-HALF_L, by0), (by1, HALF_L)):
			for z in (0.55, 1.08):
				rail.tube((x, y0, z), (x, y1, z), 0.03, 8, 0.5)
	rail.build("Railings", M["steel"])

	# ── street grates in the vault: a shaft up to each, the grate, the day
	# above it, a spot light shining down, a shaft of light in the air
	shafts = MB()
	grates = MB()
	sky = MB()
	for gi, (gy, ga) in enumerate(GRATES):
		(x0, z0), (x1, z1) = [(W * math.cos(a), SPRING + W * math.sin(a)) for a in (ga - GRATE_A, ga + GRATE_A)]
		xm = (x0 + x1) / 2
		xa, xb = min(x0, x1), max(x0, x1)
		ya, yb = gy - GRATE_Y, gy + GRATE_Y
		for x, z in ((x0, z0), (x1, z1)):
			shafts.poly([(x, ya, z - 0.03), (x, yb, z - 0.03), (x, yb, SHAFT_TOP), (x, ya, SHAFT_TOP)], [(ya, z), (yb, z), (yb, SHAFT_TOP), (ya, SHAFT_TOP)], facing=(xm - x, 0, 0))
		for y, f in ((ya, 1), (yb, -1)):
			shafts.poly([(x0, y, z0 - 0.03), (x1, y, z1 - 0.03), (x1, y, SHAFT_TOP), (x0, y, SHAFT_TOP)], [(x0, z0), (x1, z1), (x1, SHAFT_TOP), (x0, SHAFT_TOP)], facing=(0, f, 0))
		for k in range(8):
			x = xa + (k + 0.5) * (xb - xa) / 8
			grates.box((x, gy, SHAFT_TOP - 0.12), (0.04, 2 * GRATE_Y, 0.08))
		grates.box((xm, gy, SHAFT_TOP - 0.12), (xb - xa, 0.06, 0.08))
		sky.rect((xm, gy, SHAFT_TOP + 0.05), (0, 0, -1), (0, 1, 0), xb - xa, 2 * GRATE_Y, box_uv(1))
		spot_light(f"Daylight{gi}", (xm, gy, SHAFT_TOP - 0.4), (0.72, 0.86, 1.0), 300, 16.0, math.radians(30), 0.6)
		beam_m = MB()
		ztop = min(z0, z1)
		spread = 0.45
		top = [(xa, ya), (xb, ya), (xb, yb), (xa, yb)]
		bot = [(xa - spread, ya - spread), (xb + spread, ya - spread), (xb + spread, yb + spread), (xa - spread, yb + spread)]
		for k in range(4):
			ta_, tb_ = top[k], top[(k + 1) % 4]
			ba_, bb_ = bot[k], bot[(k + 1) % 4]
			mid = ((ta_[0] + tb_[0]) / 2 - xm, (ta_[1] + tb_[1]) / 2 - gy, 0)
			beam_m.poly([(ba_[0], ba_[1], 0.0), (bb_[0], bb_[1], 0.0), (tb_[0], tb_[1], ztop), (ta_[0], ta_[1], ztop)], [(0, 0), (1, 0), (1, 1), (0, 1)], facing=mid)
		beam_m.build(f"Beam{gi}", M["beam"])
	shafts.build("Shafts", M["concrete"])
	grates.build("Grates", M["iron"])
	sky.build("Day", M["daylight"])

	# ── caged lamps on the piers, warm, as torches in a game are; one over
	# the tunnel mouth
	cages = MB()
	bulbs = MB()
	lamps = [(1, -12.0), (-1, -6.0), (1, 0.0), (-1, 0.0), (1, 6.0), (-1, 12.0)]
	lamp_color = (1.0, 0.6, 0.3)
	for side, y in lamps:
		x = side * (W - PIER_D)
		z = 2.6
		tag = f"{'R' if side > 0 else 'L'}{int(y):+d}".replace("+", "p").replace("-", "m")
		name = "Lamp" + tag
		cages.box((x - side * 0.03, y, z), (0.06, 0.26, 0.36))
		cages.box((x - side * 0.17, y, z + 0.1), (0.28, 0.05, 0.05))
		bx = x - side * 0.32
		for dx, dy_ in ((0.08, 0.08), (-0.08, 0.08), (0.08, -0.08), (-0.08, -0.08)):
			cages.box((bx + dx, y + dy_, z - 0.06), (0.018, 0.018, 0.26))
		for zz in (z - 0.18, z + 0.06):
			cages.box((bx, y + 0.08, zz), (0.18, 0.018, 0.018))
			cages.box((bx, y - 0.08, zz), (0.18, 0.018, 0.018))
			cages.box((bx + 0.08, y, zz), (0.018, 0.18, 0.018))
			cages.box((bx - 0.08, y, zz), (0.018, 0.18, 0.018))
		bulb = MB()
		bulb.tube((bx, y, z - 0.15), (bx, y, z + 0.04), 0.065, 10, 0.5, caps=True)
		bulb.build("Bulb" + name, M["bulb"])
		point_light(name, (bx - side * 0.15, y, z - 0.1), lamp_color, 120, 9.0)
	cages.box((0, HALF_L - 0.05, 4.62), (0.3, 0.1, 0.22))
	cages.box((0, HALF_L - 0.3, 4.55), (0.05, 0.5, 0.05))
	bulbs.tube((0, HALF_L - 0.52, 4.4), (0, HALF_L - 0.52, 4.58), 0.06, 10, 0.5, caps=True)
	point_light("ArchLamp", (0, HALF_L - 0.75, 4.2), lamp_color, 160, 9.0)
	cages.build("Cages", M["housing"])
	bulbs.build("Bulbs", M["bulb"])

	# ── pipes: two along each wall, some up the walls, a valve on some
	pipes = MB()
	green = MB()
	for side in (1, -1):
		pipes.tube((side * (W - 0.45), -HALF_L, 3.35), (side * (W - 0.45), HALF_L, 3.35), 0.2, 16, 0.6)
		green.tube((side * (W - 0.5), -HALF_L, 2.95), (side * (W - 0.5), HALF_L, 2.95), 0.12, 12, 0.6)
		pipes.tube((side * 3.9, HALF_L - 0.25, 0), (side * 3.9, HALF_L - 0.25, 8.6), 0.2, 16, 0.6)
		green.tube((side * 4.7, HALF_L - 0.16, 0), (side * 4.7, HALF_L - 0.16, 7.6), 0.12, 12, 0.6)
	for x, y in ((W - 0.3, -9.0), (-(W - 0.3), 9.0), (-(W - 0.3), -2.5)):
		pipes.tube((x, y, 0), (x, y, SPRING), 0.16, 14, 0.6)
	pipes.build("Pipes", M["pipe"], smooth_shade=True)
	green.build("PipesGreen", M["pipe_green"], smooth_shade=True)
	valves = MB()
	for x, y, z, axis in ((W - 0.3, -9.0, 1.3, "x"), (-(W - 0.3), 9.0, 1.3, "x"), (3.9, HALF_L - 0.25, 1.4, "y"), (-3.9, HALF_L - 0.25, 1.4, "y")):
		out = Vector((-math.copysign(1, x), 0, 0)) if axis == "x" else Vector((0, -1, 0))
		c = Vector((x, y, z)) + out * 0.3
		valves.tube(tuple(c - out * 0.3), tuple(c), 0.035, 8, 0.5)
		# a wheel: a rim of short segments, and three spokes
		up = Vector((0, 0, 1))
		across = out.cross(up)
		for k in range(12):
			ta_w, tb_w = 2 * math.pi * k / 12, 2 * math.pi * (k + 1) / 12
			pa = c + (across * math.cos(ta_w) + up * math.sin(ta_w)) * 0.28
			pb = c + (across * math.cos(tb_w) + up * math.sin(tb_w)) * 0.28
			valves.tube(tuple(pa), tuple(pb), 0.035, 6, 0.5)
		for k in range(3):
			t = 2 * math.pi * k / 3
			valves.tube(tuple(c), tuple(c + (across * math.cos(t) + up * math.sin(t)) * 0.28), 0.025, 6, 0.5)
	valves.build("Valves", M["red"])

	# ── outfalls in the channel walls, pouring glowing sludge; churned foam
	# where it falls, and welling up at the near end
	outs = MB()
	dark = MB()
	falls = MB()
	foam = MB()

	def churn_disc(cx, cy, radius, a0=0.0, a1=2 * math.pi, rings=6, segs_=24):
		for i in range(rings):
			r0, r1 = radius * max(i, 0.05) / rings, radius * (i + 1) / rings
			for k in range(segs_):
				ta_c = a0 + (a1 - a0) * k / segs_
				tb_c = a0 + (a1 - a0) * (k + 1) / segs_
				pts = [
					(cx + r0 * math.cos(ta_c), cy + r0 * math.sin(ta_c), WATER_Z),
					(cx + r0 * math.cos(tb_c), cy + r0 * math.sin(tb_c), WATER_Z),
					(cx + r1 * math.cos(tb_c), cy + r1 * math.sin(tb_c), WATER_Z),
					(cx + r1 * math.cos(ta_c), cy + r1 * math.sin(ta_c), WATER_Z),
				]
				u0, u1 = 3 * k / segs_, 3 * (k + 1) / segs_
				foam.poly(pts, [(u0, r0 / radius), (u1, r0 / radius), (u1, r1 / radius), (u0, r1 / radius)], facing=(0, 0, 1))

	for side, y in ((1, -8.0), (-1, 8.0), (1, 9.5)):
		x0 = side * CH
		mouth = Vector((x0 - side * 0.35, y, -0.1))
		outs.tube((x0 + side * 0.05, y, -0.1), tuple(mouth), 0.25, 16, 0.5)
		outs.tube((x0 + side * 0.05, y, -0.1), tuple(mouth), 0.21, 16, 0.5, inward=True)
		dark.rect((x0 - side * 0.05, y, -0.1), (-side, 0, 0), (0, 0, 1), 0.44, 0.44, box_uv(1))
		n = 8
		w0, w1 = 0.26, 0.36
		drop = -0.3 - WATER_Z
		for k in range(n):
			ta, tb = k / n, (k + 1) / n
			za = -0.3 - drop * ta * ta
			zb = -0.3 - drop * tb * tb
			xa_ = mouth.x - side * 0.3 * ta
			xb_ = mouth.x - side * 0.3 * tb
			wa = w0 + (w1 - w0) * ta
			wb = w0 + (w1 - w0) * tb
			falls.poly(
				[(xa_, y - wa / 2, za), (xa_, y + wa / 2, za), (xb_, y + wb / 2, zb), (xb_, y - wb / 2, zb)],
				[(0, 1 - ta), (1, 1 - ta), (1, 1 - tb), (0, 1 - tb)],
				facing=(-side, 0, 1),
			)
		churn_disc(mouth.x - side * 0.3, y, 1.0)
	churn_disc(0, -HALF_L + 0.06, CH, 0.0, math.pi, rings=8, segs_=48)
	outs.build("Outfalls", M["pipe"], smooth_shade=True)
	dark.build("OutfallsDark", M["black"])
	falls.build("Falls", M["stream"])
	foam.build("Churn", M["churn"])

	# ── the sluice gate at the near end, the water welling up under it
	mb = MB()
	gy_ = -HALF_L + 0.08
	mb.rect((0, gy_, 0.7), (0, 1, 0), (0, 0, 1), 2 * CH, 2.4, box_uv(1.0))
	for z in (0.0, 0.8, 1.6):
		mb.box((0, gy_ + 0.05, z), (2 * CH, 0.08, 0.14), 1.0)
	mb.build("Gate", M["steel"])
	mb = MB()
	for x in (-CH - 0.1, CH + 0.1):
		mb.box((x, gy_ + 0.1, 1.0), (0.22, 0.16, 3.2), 1.0)
	mb.box((0, gy_ + 0.1, 2.5), (2 * CH + 0.6, 0.18, 0.3), 1.0)
	mb.build("GateFrame", M["hazard"])

	# ── a ladder up the left wall to a hatch
	lad = MB()
	ly = -9.5
	for x in (-0.25, 0.25):
		lad.box((-W + 0.18, ly + x, 2.3), (0.05, 0.06, 4.6))
	for k in range(14):
		lad.box((-W + 0.18, ly, 0.3 + k * 0.32), (0.04, 0.5, 0.04))
	lad.build("Ladder", M["iron"])
	hatch = MB()
	hatch.rect((-W + 0.02, ly, 4.9), (1, 0, 0), (0, 0, 1), 1.0, 1.0, box_uv(1.0))
	hatch.build("Hatch", M["steel"])

	# ── drums and crates on the walkways, a toxic spill by the near drums
	drums = MB()
	for x, y in ((-6.3, -14.6), (-6.4, -13.8), (-5.6, -14.4), (6.2, -3.2), (6.3, -2.5), (-6.2, 4.6)):
		drums.tube((x, y, 0), (x, y, 0.9), 0.3, 14, 1.0, caps=True, uv_around=True)
	tipped = MB()
	tipped.tube((0, 0, -0.45), (0, 0, 0.45), 0.3, 14, 1.0, caps=True, uv_around=True)
	drums.add(tipped, Matrix.Translation((-5.0, -13.2, 0.3)) @ Matrix.Rotation(math.radians(25), 4, "Z") @ Matrix.Rotation(math.radians(90), 4, "X"))
	drums.build("Drums", M["drum"], smooth_shade=True)
	ooze = MB()
	for k in range(20):
		a0, a1 = 2 * math.pi * k / 20, 2 * math.pi * (k + 1) / 20
		cx, cy = -4.4, -12.8
		ooze.poly([(cx, cy, 0.006), (cx + 0.9 * math.cos(a0), cy + 0.6 * math.sin(a0), 0.006), (cx + 0.9 * math.cos(a1), cy + 0.6 * math.sin(a1), 0.006)], [(0, 0), (1, 0), (1, 1)], facing=(0, 0, 1))
	ooze.build("Ooze", M["ooze"])
	point_light("OozeGlow", (-4.4, -12.8, 0.4), (0.35, 1.0, 0.3), 70, 3.5, 0.3)
	crates = MB()
	for x, y, s, rot, zc in ((6.3, -10.5, 0.8, 0.1, 0.4), (6.35, -9.6, 0.7, -0.15, 0.35), (6.3, -10.3, 0.6, 0.3, 1.1), (-6.3, -1.0, 0.9, 0.05, 0.45), (-5.4, -0.9, 0.6, 0.4, 0.3)):
		cr = MB()
		cr.box((0, 0, 0), (s, s, s), uv="face")
		crates.add(cr, Matrix.Translation((x, y, zc)) @ Matrix.Rotation(rot, 4, "Z"))
	crates.build("Crates", M["crate"])
	signs = MB()
	for side, y in ((1, -6.0), (-1, 6.0), (1, 12.0)):
		x = side * (W - PIER_D - 0.01)
		signs.rect((x, y, 1.6), (-side, 0, 0), (0, 0, 1), 0.6, 0.6, lambda p, n, y=y, side=side: (0.5 - side * (p.y - y) / 0.6, (p.z - 1.3) / 0.6))
	signs.build("Signs", M["sign"])

	# ── the hideout, at the far end of the right walkway: a couch, a rug,
	# a TV on a crate, a bulb, pizza
	cx, cy = 6.4, 13.2
	couch = MB()
	couch.box((cx, cy, 0.22), (0.9, 2.2, 0.44))
	couch.box((cx + 0.33, cy, 0.7), (0.24, 2.2, 0.52))
	couch.box((cx - 0.02, cy - 1.0, 0.58), (0.86, 0.22, 0.28))
	couch.box((cx - 0.02, cy + 1.0, 0.58), (0.86, 0.22, 0.28))
	couch.build("Couch", M["couch"])
	rug = MB()
	rug.rect((5.3, cy, 0.004), (0, 0, 1), (0, 1, 0), 2.4, 3.0, box_uv(1))
	rug.build("Rug", M["rug"])
	stand = MB()
	for (x, y, z, s, rot) in ((4.5, cy, 0.25, 0.5, 0.0), (6.3, 14.9, 0.3, 0.6, 0.0), (6.35, 14.9, 0.85, 0.5, 0.3), (6.3, 11.5, 0.22, 0.44, 0.0)):
		cr = MB()
		cr.box((0, 0, 0), (s, s, s), uv="face")
		stand.add(cr, Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, "Z"))
	stand.build("HideoutCrates", M["crate"])
	tv = MB()
	tv.box((4.5, cy, 0.74), (0.45, 0.6, 0.48))
	tv.build("TV", M["tv"])
	scr = MB()
	scr.rect((4.73, cy, 0.75), (1, 0, 0), (0, 0, 1), 0.48, 0.36, box_uv(1))
	scr.build("Screen", M["screen"])
	pizza = MB()
	pizza.box((6.3, 11.5, 0.47), (0.42, 0.42, 0.05))
	top_box = MB()
	top_box.box((0, 0, 0), (0.42, 0.42, 0.05))
	pizza.add(top_box, Matrix.Translation((6.32, 11.48, 0.52)) @ Matrix.Rotation(0.2, 4, "Z"))
	pizza.build("PizzaBoxes", M["cardboard"])
	point_light("TVGlow", (5.0, cy, 0.8), (0.45, 0.7, 1.0), 50, 3.0, 0.2)
	wire = MB()
	wire.tube((5.6, cy, 3.3), (5.6, cy, 2.42), 0.008, 6, 0.5)
	wire.build("BulbWire", M["ink"])
	warm = MB()
	warm.tube((5.6, cy, 2.3), (5.6, cy, 2.42), 0.05, 10, 0.5, caps=True)
	warm.build("WarmBulb", M["warm"])
	point_light("HideoutBulb", (5.6, cy, 2.2), (1.0, 0.66, 0.36), 90, 5.5, 0.05)

	# ── rubbish caught at the tunnel mouth, and some drifting toward it
	reds = MB()
	whites = MB()
	browns = MB()
	for i in range(22):
		x = float(rng.uniform(-2.4, 2.4))
		y = float(rng.uniform(13.2, 15.7))
		rot = Matrix.Rotation(float(rng.uniform(0, math.pi)), 4, "Z")
		kind = i % 3
		target = (reds, whites, browns)[kind]
		size = [(0.14, 0.08, 0.08), (0.3, 0.1, 0.1), (0.55, 0.2, 0.04)][kind]
		target.box((0, 0, 0), size, 1.0, matrix=Matrix.Translation((x, y, WATER_Z + 0.01)) @ rot)
	reds.build("RubbishRed", M["red"])
	whites.build("RubbishWhite", M["white"])
	browns.build("RubbishBrown", M["cardboard"])
	drift = [
		("Crate", M["crate"], (0.55, 0.55, 0.55), (-1.0, -7.0, WATER_Z - 0.12), "face"),
		("PizzaBox", M["cardboard"], (0.42, 0.42, 0.05), (1.4, -1.5, WATER_Z + 0.02), None),
		("Can", M["red"], (0.14, 0.08, 0.08), (0.4, 6.0, WATER_Z + 0.01), None),
		("Bottle", M["white"], (0.3, 0.09, 0.09), (-1.5, 10.0, WATER_Z + 0.01), None),
	]
	for name, mat, size, loc, uv in drift:
		mb = MB()
		mb.box((0, 0, 0), size, uv=uv)
		ob = mb.build(name, mat)
		ob.location = loc
		ob.rotation_euler = (0, 0, float(rng.uniform(0, math.pi)))

	# ── tags
	text_mesh("TagMelonInk", "MELON", 1.2, M["ink"], far_wall_text(1.4, 5.3, 0.07, out=0.016), offset=0.05)
	text_mesh("TagMelon", "MELON", 1.2, M["spray_red"], far_wall_text(1.4, 5.3, 0.07, out=0.026), offset=0.01)
	text_mesh("TagJsInk", "js", 0.9, M["ink"], far_wall_text(-2.6, 5.0, -0.12, out=0.016), offset=0.05)
	text_mesh("TagJs", "js", 0.9, M["spray_red"], far_wall_text(-2.6, 5.0, -0.12, out=0.026), offset=0.01)
	text_mesh("TagGameInk", "GAME ON", 0.7, M["ink"], side_wall_text(-3.0, 1.9, -1, -0.05, out=0.016), offset=0.05)
	text_mesh("TagGame", "GAME ON", 0.7, M["spray_cyan"], side_wall_text(-3.0, 1.9, -1, -0.05, out=0.026), offset=0.01)
	text_mesh("TagHomeInk", "HOME", 0.6, M["ink"], side_wall_text(13.2, 1.8, 1, 0.06, out=0.016), offset=0.05)
	text_mesh("TagHome", "HOME", 0.6, M["spray_yellow"], side_wall_text(13.2, 1.8, 1, 0.06, out=0.026), offset=0.01)

	world = bpy.data.worlds.new("World")
	scene.world = world
	try:
		world.use_nodes = True
	except Exception:
		pass
	bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
	bg.inputs["Color"].default_value = (0.006, 0.005, 0.01, 1)
	print(f"built {time.time() - t0:.1f}s, objects {len(bpy.data.objects)}")


def cycles(samples, w, h):
	scene.render.engine = "CYCLES"
	try:
		prefs = bpy.context.preferences.addons["cycles"].preferences
		prefs.compute_device_type = "METAL"
		prefs.get_devices()
		for d in prefs.devices:
			d.use = True
		scene.cycles.device = "GPU"
	except Exception as e:
		print("GPU setup failed:", e)
	scene.cycles.samples = samples
	scene.cycles.use_denoising = True
	scene.render.resolution_x = w
	scene.render.resolution_y = h
	scene.render.resolution_percentage = 100
	scene.render.image_settings.file_format = "PNG"
	scene.view_settings.exposure = 0.6


def render_preview():
	cd = bpy.data.cameras.new("preview")
	cd.lens = 16
	cam = bpy.data.objects.new("preview", cd)
	coll.objects.link(cam)
	cam.location = (4.6, -14.0, 1.65)
	cam.rotation_euler = (math.radians(86), 0, math.radians(12))
	scene.camera = cam
	cycles(64, 960, 540)
	scene.render.filepath = os.path.join(OUT, "preview.png")
	t0 = time.time()
	bpy.ops.render.render(write_still=True)
	print(f"preview {time.time() - t0:.1f}s")
	bpy.data.objects.remove(cam)


def render_pano():
	# the shafts of light, the mist and the haze are seen where they are;
	# reflected from a picture taken at one point, they would streak the
	# water at the wrong places
	for ob in bpy.data.objects:
		if ob.name.startswith(("Beam", "Mist", "Haze")):
			ob.hide_render = True
	cd = bpy.data.cameras.new("pano")
	cd.type = "PANO"
	cd.panorama_type = "EQUIRECTANGULAR"
	cam = bpy.data.objects.new("pano", cd)
	coll.objects.link(cam)
	cam.location = (0, 0, 1.2)
	cam.rotation_euler = (math.radians(90), 0, 0)
	scene.camera = cam
	cycles(256, 2048, 1024)
	scene.render.filepath = os.path.join(OUT, "pano.png")
	t0 = time.time()
	bpy.ops.render.render(write_still=True)
	print(f"pano {time.time() - t0:.1f}s")
	bpy.data.objects.remove(cam)
	for ob in bpy.data.objects:
		ob.hide_render = False


def export():
	for bsdf in GLOWING:
		bsdf.inputs["Emission Strength"].default_value = 0.0
	path = os.path.join(OUT, "sewer.glb")
	bpy.ops.export_scene.gltf(
		filepath=path,
		export_format="GLB",
		export_apply=True,
		export_lights=True,
		export_cameras=False,
		export_image_format="JPEG",
		export_jpeg_quality=86,
		export_yup=True,
	)
	print("exported", path, os.path.getsize(path))


build()
if WHAT in ("preview", "all") or "preview" in WHAT:
	render_preview()
if WHAT in ("pano", "all") or "pano" in WHAT:
	render_pano()
if WHAT in ("export", "all") or "export" in WHAT:
	export()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "sewer.blend"))
