"""
The blocky world at sunset the "Sky Reflections" sphere mirrors, built in
Blender.

  blender -b --factory-startup --python build_voxel_world.py -- OUT_DIR

Builds an island of blocks in a calm sea (grass, sand, dirt, stone and snow,
blocky trees, flat block clouds and a square sun going down, the sky glowing
round it), then renders it with Cycles
through an equirectangular camera standing in a meadow at its middle:
OUT_DIR/pano.png, 2048 x 1024, saved for the example as voxel_sunset.jpg
(quality 85).

The sun stands where the example expects it (SUN_ACROSS and SUN_HEIGHT in
ExampleSkyReflections.tsx): low over the sea to the south, 0.04 of the way
across the panorama and 0.12 radians up. Everything in it is made here, from no outside asset.
"""
import bpy
import math
import os
import sys
import time
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection
rng = np.random.default_rng(3)

HALF = 110  # the island's blocks run from -HALF to HALF on x and y
SEA = 5.8  # the water's surface; a block whose top is at 5 or less is under it
MEADOW = 8  # the height of the meadow round the middle, where the eye stands
EYE = 1.6
SUN_ACROSS = 0.04
SUN_HEIGHT = 0.12
CLOUD_Z = 110


# ─── noise ────────────────────────────────────────────────────────
def vnoise(n, cells):
	g = rng.random((cells + 1, cells + 1)).astype(np.float32)
	t = np.linspace(0, cells, n, endpoint=False, dtype=np.float32)
	i = np.floor(t).astype(int)
	f = t - i
	f = f * f * (3 - 2 * f)
	a = g[np.ix_(i, i)]
	b = g[np.ix_(i, i + 1)]
	c = g[np.ix_(i + 1, i)]
	d = g[np.ix_(i + 1, i + 1)]
	fy = f[:, None]
	fx = f[None, :]
	return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


def fbm(n, cells, octaves=4):
	out = np.zeros((n, n), np.float32)
	amp, tot = 1.0, 0.0
	for o in range(octaves):
		out += amp * vnoise(n, cells * 2**o)
		tot += amp
		amp *= 0.5
	return out / tot


# ─── the island ───────────────────────────────────────────────────
N = 2 * HALF
xs = np.arange(-HALF, HALF)
gx, gy = np.meshgrid(xs, xs, indexing="ij")
# the island's middle is to the north: the meadow is near its south shore,
# so the sea shows one way and the hills the other
coast = np.hypot(gx, gy - 45) + (fbm(N, 4, 2) - 0.5) * 30
land = fbm(N, 5)
height = 5 + land * 9
# two peaks to the north, snow on the higher
for px, py, peak, spread in ((30, 70, 30, 22), (-45, 55, 20, 18), (60, 20, 12, 14)):
	height += peak * np.exp(-((gx - px) ** 2 + (gy - py) ** 2) / (2 * spread**2))
# down to beaches and the sea at the shore
height = np.where(coast > 52, height - (coast - 52) * 0.8, height)
r = np.hypot(gx, gy)
# the meadow round the middle: flat, so the sphere stands on open grass
flat = np.clip((r - 6) / 26, 0, 1)
flat = flat * flat * (3 - 2 * flat)
height = MEADOW * (1 - flat) + height * flat
H = np.clip(np.round(height), 1, 40).astype(int)

# ─── blocks, as faces ─────────────────────────────────────────────
# each face: 4 corners, a colour, and a "pixel" UV square
faces_v = []
faces_c = []

def linear(*c):
	"""a colour as seen on screen, made linear for the colour attribute"""
	return tuple(v**2.2 for v in c)


GRASS = linear(0.46, 0.72, 0.24)
DIRT = linear(0.55, 0.38, 0.24)
STONE = linear(0.55, 0.55, 0.57)
SAND = linear(0.9, 0.84, 0.58)
SNOW = linear(0.96, 0.97, 1.0)
TRUNK = linear(0.45, 0.31, 0.17)
LEAVES = linear(0.3, 0.6, 0.18)
CLOUD = (1.0, 1.0, 1.0)


def jitter(c, amount=0.1):
	k = 1 + (rng.random() - 0.5) * 2 * amount
	return (c[0] * k, c[1] * k, c[2] * k)


def quad(p0, p1, p2, p3, color):
	faces_v.append((p0, p1, p2, p3))
	faces_c.append(color)


def cube_faces(x, y, z, color, skip=()):
	"""the faces of one block at (x, y, z), its corner, but those in `skip`"""
	x1, y1, z1 = x + 1, y + 1, z + 1
	if "top" not in skip:
		quad((x, y, z1), (x1, y, z1), (x1, y1, z1), (x, y1, z1), jitter(color))
	if "bottom" not in skip:
		quad((x, y, z), (x, y1, z), (x1, y1, z), (x1, y, z), jitter(color))
	if "-x" not in skip:
		quad((x, y, z), (x, y, z1), (x, y1, z1), (x, y1, z), jitter(color))
	if "+x" not in skip:
		quad((x1, y, z), (x1, y1, z), (x1, y1, z1), (x1, y, z1), jitter(color))
	if "-y" not in skip:
		quad((x, y, z), (x1, y, z), (x1, y, z1), (x, y, z1), jitter(color))
	if "+y" not in skip:
		quad((x, y1, z), (x, y1, z1), (x1, y1, z1), (x1, y1, z), jitter(color))


def side_color(top, z):
	if top <= 6:
		return SAND
	if z >= top - 3:
		return DIRT
	return STONE


t0 = time.time()
for i in range(N):
	for j in range(N):
		h = H[i, j]
		x, y = xs[i], xs[j]
		if h <= 5:
			top_color = SAND
		elif h <= 6:
			top_color = SAND
		elif h >= 24:
			top_color = SNOW
		elif h >= 18:
			top_color = STONE
		else:
			top_color = GRASS
		quad((x, y, h), (x + 1, y, h), (x + 1, y + 1, h), (x, y + 1, h), jitter(top_color))
		for di, dj, axis in ((-1, 0, "-x"), (1, 0, "+x"), (0, -1, "-y"), (0, 1, "+y")):
			ni, nj = i + di, j + dj
			hn = H[ni, nj] if 0 <= ni < N and 0 <= nj < N else 0
			for z in range(max(hn, 0), h):
				c = jitter(side_color(h, z))
				x0, y0 = x + max(di, 0), y + max(dj, 0)
				if axis in ("-x", "+x"):
					p = [(x0, y, z), (x0, y + 1, z), (x0, y + 1, z + 1), (x0, y, z + 1)]
				else:
					p = [(x, y0, z), (x + 1, y0, z), (x + 1, y0, z + 1), (x, y0, z + 1)]
				if axis in ("-x", "+y"):
					p = p[::-1]
				quad(*p, c)
print(f"terrain {len(faces_v)} faces, {time.time() - t0:.1f}s")

# trees on the grass, but not in the meadow
trees = 0
for _ in range(900):
	i, j = rng.integers(2, N - 2, 2)
	h = H[i, j]
	x, y = xs[i], xs[j]
	inland = coast[i, j] < 46
	if not (7 <= h < 17) or not inland or math.hypot(x, y) < 18 or trees >= 130:
		continue
	trees += 1
	trunk = int(rng.integers(4, 7))
	for k in range(trunk):
		cube_faces(x, y, h + k, TRUNK, skip=("top", "bottom"))
	top = h + trunk
	for dz, rad in ((-2, 2), (-1, 2), (0, 1), (1, 1)):
		for a in range(-rad, rad + 1):
			for b in range(-rad, rad + 1):
				if abs(a) == rad and abs(b) == rad and rng.random() < 0.6:
					continue
				if a == 0 and b == 0 and dz < 0:
					continue
				cube_faces(x + a, y + b, top + dz, LEAVES)
print(f"trees {trees}")

# flat clouds of big blocks, high up and far off, so they sit low in the
# sky round the horizon rather than overhead
terrain_faces = len(faces_v)
C = 10
cn = 160
cloud = fbm(cn, 8, 3) > 0.58
ci, cj = np.meshgrid(np.arange(cn), np.arange(cn), indexing="ij")
cloud &= np.hypot(ci - cn // 2, cj - cn // 2) * C > 220
for i in range(cn):
	for j in range(cn):
		if not cloud[i, j]:
			continue
		x, y = (i - cn // 2) * C, (j - cn // 2) * C
		skip = []
		if i > 0 and cloud[i - 1, j]:
			skip.append("-x")
		if i < cn - 1 and cloud[i + 1, j]:
			skip.append("+x")
		if j > 0 and cloud[i, j - 1]:
			skip.append("-y")
		if j < cn - 1 and cloud[i, j + 1]:
			skip.append("+y")
		n0 = len(faces_v)
		cube_faces(0, 0, 0, CLOUD, skip=skip)
		for f in range(n0, len(faces_v)):
			faces_v[f] = tuple((x + px * C, y + py * C, CLOUD_Z + pz * 2) for px, py, pz in faces_v[f])
			faces_c[f] = CLOUD
print(f"all {len(faces_v)} faces")
cloud_v, cloud_c = faces_v[terrain_faces:], faces_c[terrain_faces:]
faces_v, faces_c = faces_v[:terrain_faces], faces_c[:terrain_faces]


def build(name, faces, colors, mat):
	n = len(faces)
	verts = np.array(faces, np.float32).reshape(-1, 3)
	me = bpy.data.meshes.new(name)
	me.vertices.add(n * 4)
	me.vertices.foreach_set("co", verts.ravel())
	me.loops.add(n * 4)
	me.loops.foreach_set("vertex_index", np.arange(n * 4, dtype=np.int32))
	me.polygons.add(n)
	me.polygons.foreach_set("loop_start", np.arange(0, n * 4, 4, dtype=np.int32))
	me.polygons.foreach_set("loop_total", np.full(n, 4, np.int32))
	# each face shows the whole pixel texture
	uv = me.uv_layers.new(name="UVMap")
	uv.data.foreach_set("uv", np.tile(np.array([0, 0, 1, 0, 1, 1, 0, 1], np.float32), n))
	col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
	c = np.repeat(np.array([(*c, 1.0) for c in colors], np.float32), 4, axis=0)
	col.data.foreach_set("color", c.ravel())
	me.update()
	me.validate()
	ob = bpy.data.objects.new(name, me)
	coll.objects.link(ob)
	me.materials.append(mat)
	return ob


# a block's face: a few shades of grey in 16 x 16 pixels, a darker rim
img = bpy.data.images.new("pixels", 16, 16)
px = 0.86 + 0.14 * rng.random((16, 16)).astype(np.float32)
px[0, :] *= 0.88
px[-1, :] *= 0.88
px[:, 0] *= 0.88
px[:, -1] *= 0.88
rgba = np.ones((16, 16, 4), np.float32)
rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = px
img.pixels.foreach_set(rgba.ravel())

blocks = bpy.data.materials.new("Blocks")
blocks.use_nodes = True
nt = blocks.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = img
tex.interpolation = "Closest"
attr = nt.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Col"
mul = nt.nodes.new("ShaderNodeMix")
mul.data_type = "RGBA"
mul.blend_type = "MULTIPLY"
mul.inputs["Factor"].default_value = 1.0
nt.links.new(attr.outputs["Color"], mul.inputs["A"])
nt.links.new(tex.outputs["Color"], mul.inputs["B"])
nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.9
build("World", faces_v, faces_c, blocks)
# the clouds: white, a little bright of themselves, so their undersides do
# not go the blue of the sky lighting them
white = bpy.data.materials.new("Cloud")
white.use_nodes = True
w = next(n for n in white.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
w.inputs["Base Color"].default_value = (1, 1, 1, 1)
# a sunset's pink, where the low sun does not reach
w.inputs["Emission Color"].default_value = (1.0, 0.66, 0.56, 1)
w.inputs["Emission Strength"].default_value = 0.5
build("Clouds", cloud_v, cloud_c, white)

# the sea, out to the horizon
sea = bpy.data.materials.new("Sea")
sea.use_nodes = True
s = next(n for n in sea.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
s.inputs["Base Color"].default_value = (*linear(0.2, 0.5, 0.85), 1)
s.inputs["Roughness"].default_value = 0.08
bpy.ops.mesh.primitive_plane_add(size=20000, location=(0, 0, SEA))
bpy.context.object.data.materials.append(sea)

# a square sun, where the example expects it, and its light
turn = (SUN_ACROSS - 0.5) * math.pi * 2
sun_dir = (math.sin(turn) * math.cos(SUN_HEIGHT), math.cos(turn) * math.cos(SUN_HEIGHT), math.sin(SUN_HEIGHT))
glow = bpy.data.materials.new("Sun")
glow.use_nodes = True
g = next(n for n in glow.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
g.inputs["Emission Color"].default_value = (1.0, 0.45, 0.12, 1)
g.inputs["Emission Strength"].default_value = 18.0
eye = (0.5, 0.5, MEADOW + EYE)
far = 1500
bpy.ops.mesh.primitive_plane_add(size=100, location=tuple(eye[k] + sun_dir[k] * far for k in range(3)))
disc = bpy.context.object
disc.data.materials.append(glow)
# it stands in the sun's direction: casting a shadow, it would shade the very
# meadow the sun lights
disc.visible_shadow = False
# facing the eye
disc.rotation_mode = "QUATERNION"
from mathutils import Vector

disc.rotation_quaternion = (-Vector(sun_dir)).to_track_quat("Z", "Y")
light = bpy.data.lights.new("Sun", "SUN")
light.energy = 5.0
light.color = (1.0, 0.52, 0.26)
light.angle = math.radians(2)
lamp = bpy.data.objects.new("Sun", light)
coll.objects.link(lamp)
lamp.rotation_mode = "QUATERNION"
lamp.rotation_quaternion = (-Vector(sun_dir)).to_track_quat("-Z", "Y")

# the sky at sunset: orange at the horizon, pink above it, a deep blue-purple
# overhead, and a glow round the sun
world = bpy.data.worlds.new("Sky")
scene.world = world
world.use_nodes = True
wt = world.node_tree
bg = next(n for n in wt.nodes if n.type == "BACKGROUND")
coord = wt.nodes.new("ShaderNodeTexCoord")
sep = wt.nodes.new("ShaderNodeSeparateXYZ")
ramp = wt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].position = 0.0
ramp.color_ramp.elements[0].color = (*linear(1.0, 0.6, 0.36), 1)
ramp.color_ramp.elements[1].position = 0.6
ramp.color_ramp.elements[1].color = (*linear(0.2, 0.2, 0.45), 1)
pink = ramp.color_ramp.elements.new(0.16)
pink.color = (*linear(0.88, 0.5, 0.58), 1)
wt.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
wt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
# the glow: how near the sun each direction looks
toward = wt.nodes.new("ShaderNodeVectorMath")
toward.operation = "DOT_PRODUCT"
toward.inputs[1].default_value = sun_dir
wt.links.new(coord.outputs["Generated"], toward.inputs[0])
halo = wt.nodes.new("ShaderNodeValToRGB")
halo.color_ramp.elements[0].position = 0.75
halo.color_ramp.elements[0].color = (0, 0, 0, 1)
halo.color_ramp.elements[1].position = 1.0
halo.color_ramp.elements[1].color = (*linear(1.0, 0.62, 0.3), 1)
wt.links.new(toward.outputs["Value"], halo.inputs["Fac"])
add = wt.nodes.new("ShaderNodeMix")
add.data_type = "RGBA"
add.blend_type = "ADD"
add.inputs["Factor"].default_value = 1.0
wt.links.new(ramp.outputs["Color"], add.inputs["A"])
wt.links.new(halo.outputs["Color"], add.inputs["B"])
wt.links.new(add.outputs["Result"], bg.inputs["Color"])
# the sky lights the shade, the sun the rest: a sky as bright as it looks
# would tint every block blue
bg.inputs["Strength"].default_value = 0.9

# the panorama, from the meadow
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
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.render.resolution_x = 2048
scene.render.resolution_y = 1024
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"
scene.view_settings.exposure = 0.8
cd = bpy.data.cameras.new("pano")
cd.type = "PANO"
cd.panorama_type = "EQUIRECTANGULAR"
# far enough for the clouds and the sun (Blender stops at 100 m)
cd.clip_end = 5000
cam = bpy.data.objects.new("pano", cd)
coll.objects.link(cam)
cam.location = eye
cam.rotation_euler = (math.radians(90), 0, 0)
scene.camera = cam
scene.render.filepath = os.path.join(OUT, "pano.png")
t0 = time.time()
bpy.ops.render.render(write_still=True)
print(f"pano {time.time() - t0:.1f}s")
