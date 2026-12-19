"""Shared Y-up patch mesher and vertex ambient occlusion for both water parks."""
from math import sin, cos, tau, sqrt
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

materials = {}
def finishes(spec):
    for name, rough, metal in spec:
        mat = bpy.data.materials.new(name)
        mat.roughness, mat.metallic = rough, metal
        mat.diffuse_color = (1, 1, 1, 1)
        materials[name] = mat


points, faces, dyes, coords, slots = [], [], [], [], []
up = Vector((0, 1, 0))


def surface(nx, ny, sample, color, finish):
    dye = Vector([(int(color[i:i+2], 16)/255)**2.2 for i in (0, 2, 4)])
    slot = list(materials).index(finish)
    for j in range(ny+1):
        for i in range(nx+1):
            p, shade, uv = sample(i/nx, j/ny)
            points.append((p[0], -p[2], p[1]))
            dyes.append(dye*shade)
            coords.append(uv)
            if i and j:
                k = len(points)-1
                faces.append((k-nx-2, k-nx-1, k, k-1))
                slots.append(slot)


def emit(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    for mat in materials.values():
        mesh.materials.append(mat)
    for face, slot in zip(mesh.polygons, slots):
        face.material_index = slot
        face.use_smooth = True
    uv = mesh.uv_layers.new()
    color = mesh.color_attributes.new('Dye', 'FLOAT_COLOR', 'CORNER')
    for loop in mesh.loops:
        uv.data[loop.index].uv = coords[loop.vertex_index]
        color.data[loop.index].color = (*dyes[loop.vertex_index], 1)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.001)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    # A short-range hemispherical visibility bake keeps crevices and the
    # underside of overlapping leaves legible even without live shadows.
    tree = BVHTree.FromBMesh(bm)
    tint = bm.loops.layers.float_color['Dye']
    rays = [Vector((cos(i*2.4)*sqrt(1-z*z), sin(i*2.4)*sqrt(1-z*z), z))
            for i in range(32) for z in [(i+.5)/16-1]]
    for v in bm.verts:
        n = v.normal
        origin = v.co + n*.12
        occ = 0
        for ray in rays:
            weight = n.dot(ray)
            if weight > 0:
                distance = tree.ray_cast(origin, ray, 23)[3]
                if distance is not None:
                    occ += weight*(1-distance/23)
        for loop in v.link_loops:
            rgb = loop[tint]
            for c in range(3):
                rgb[c] *= max(.33, 1-.093*occ)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    for a in points, faces, dyes, coords, slots:
        a.clear()


def tube(path, r, color, finish='Steel', sides=8):
    path = list(map(Vector, path))
    frames = []
    n = up
    for i in range(len(path)):
        t = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
        if abs(n.dot(t)) > .99:
            n = Vector((1, 0, 0))
        b = t.cross(n).normalized()
        n = b.cross(t)
        frames.append((n, b))

    def sample(u, v):
        i = round(v*(len(path)-1))
        a, b = frames[i]
        radius = r(v) if callable(r) else r
        return path[i]+(a*cos(tau*u)+b*sin(tau*u))*radius, 1, (u, v)
    surface(sides, len(path)-1, sample, color, finish)


def radial(a):
    return Vector((cos(a), 0, sin(a)))
