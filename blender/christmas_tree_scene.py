import bpy
import math
import os
import random
from mathutils import Vector, Matrix


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDER_DIR = os.path.join(ROOT, "renders")
os.makedirs(RENDER_DIR, exist_ok=True)
random.seed(12252026)
GOLDEN_ANGLE = math.radians(137.507764)


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def material(name, base, metallic=0.0, roughness=0.5, emission=None, strength=0.0, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def make_green_materials():
    specs = [
        ("Fir Deep", (0.008, 0.052, 0.033), 0.69),
        ("Fir Mid", (0.016, 0.105, 0.062), 0.64),
        ("Fir Lit", (0.025, 0.17, 0.085), 0.6),
        ("Fir Tips", (0.052, 0.235, 0.11), 0.56),
        ("Fir Cool", (0.018, 0.145, 0.118), 0.61),
    ]
    return [material(name, color, roughness=rough) for name, color, rough in specs]


class BladeMesh:
    def __init__(self):
        self.verts = []
        self.faces = []

    def add_folded_blade(self, base, direction, length, width, fold=0.025, curl=0.035):
        axis = Vector(direction).normalized()
        up = Vector((0.0, 0.0, 1.0))
        side = axis.cross(up)
        if side.length < 0.001:
            side = Vector((1.0, 0.0, 0.0))
        side.normalize()
        normal = side.cross(axis).normalized()
        if normal.z < 0:
            normal.negate()

        start = len(self.verts)
        base = Vector(base)
        # A keeled lanceolate spray. The raised center ridge catches light like a bundle of needles.
        points = [
            base,
            base + axis * (length * 0.25) - side * (width * 0.34) + normal * (curl * 0.25),
            base + axis * (length * 0.55) - side * (width * 0.50) + normal * (curl * 0.55),
            base + axis * (length * 0.82) - side * (width * 0.28) + normal * (curl * 0.25),
            base + axis * length + normal * (curl * 0.7),
            base + axis * (length * 0.82) + side * (width * 0.28) + normal * (curl * 0.25),
            base + axis * (length * 0.55) + side * (width * 0.50) + normal * (curl * 0.55),
            base + axis * (length * 0.25) + side * (width * 0.34) + normal * (curl * 0.25),
            base + axis * (length * 0.26) + normal * fold,
            base + axis * (length * 0.58) + normal * (fold * 1.12),
            base + axis * (length * 0.86) + normal * (fold * 0.68),
        ]
        self.verts.extend([(p.x, p.y, p.z) for p in points])
        s = start
        self.faces.extend([
            (s + 0, s + 1, s + 8),
            (s + 1, s + 2, s + 9, s + 8),
            (s + 2, s + 3, s + 10, s + 9),
            (s + 3, s + 4, s + 10),
            (s + 0, s + 8, s + 7),
            (s + 8, s + 9, s + 6, s + 7),
            (s + 9, s + 10, s + 5, s + 6),
            (s + 10, s + 4, s + 5),
        ])

    def to_object(self, name, mat, collection):
        mesh = bpy.data.meshes.new(name + " Mesh")
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        collection.objects.link(obj)
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        return obj


def envelope(t):
    # Continuous cone silhouette: widest at the lowest branches, tapering smoothly to the tip.
    return 1.69 * math.pow(max(0.0, 1.0 - t), 0.91) + 0.035


def build_fir(collection, greens):
    builders = [BladeMesh() for _ in greens]
    branch_count = 860
    golden_angle = GOLDEN_ANGLE

    for index in range(branch_count):
        t = index / (branch_count - 1)
        # A slightly eased distribution keeps the crown from thinning out too soon.
        z = 0.58 + 4.93 * (t ** 0.985)
        radius = envelope(t)
        angle = index * golden_angle + random.uniform(-0.055, 0.055)
        radial = Vector((math.cos(angle), math.sin(angle), 0.0))
        tangent = Vector((-math.sin(angle), math.cos(angle), 0.0))
        branch_length = radius * random.uniform(0.93, 1.06)
        origin = radial * 0.035 + Vector((0.0, 0.0, z))
        droop = (0.19 + 0.18 * (1.0 - t)) * random.uniform(0.82, 1.18)
        spray_count = 11 if t < 0.84 else 8

        for spray in range(spray_count):
            u = 0.07 + 0.93 * spray / max(1, spray_count - 1)
            u += random.uniform(-0.035, 0.035)
            center = origin + radial * (branch_length * u)
            center.z -= droop * (u ** 1.36)

            # Alternating side sprays create a feathery, full branch rather than radial spikes.
            side_sign = -1.0 if spray % 2 else 1.0
            fan = side_sign * (0.62 * (1.0 - 0.55 * u)) + random.uniform(-0.14, 0.14)
            direction = radial * math.cos(fan) + tangent * math.sin(fan)
            direction.z = -0.105 - 0.075 * (1.0 - u) + random.uniform(-0.045, 0.04)
            direction.normalize()

            upper_taper = 0.40 + 0.60 * min(1.0, (1.0 - t) / 0.23)
            branch_scale = (0.70 + 0.44 * (1.0 - t)) * (0.48 + 0.52 * upper_taper)
            length = branch_scale * (0.27 + 0.18 * (1.0 - u)) * random.uniform(0.88, 1.16)
            width = length * random.uniform(0.29, 0.40)
            mat_index = random.choices(range(5), weights=[8, 22, 32, 23, 15], k=1)[0]
            builders[mat_index].add_folded_blade(
                center,
                direction,
                length,
                width,
                fold=random.uniform(0.018, 0.04),
                curl=random.uniform(0.02, 0.055),
            )

            # A shorter companion blade breaks up perfectly mirrored symmetry.
            if spray < spray_count - 1:
                companion_angle = fan + side_sign * random.uniform(0.16, 0.31)
                companion_dir = radial * math.cos(companion_angle) + tangent * math.sin(companion_angle)
                companion_dir.z = direction.z + random.uniform(-0.06, 0.03)
                companion_dir.normalize()
                builders[mat_index].add_folded_blade(
                    center + tangent * random.uniform(-0.025, 0.025),
                    companion_dir,
                    length * random.uniform(0.68, 0.9),
                    width * random.uniform(0.72, 0.9),
                    fold=random.uniform(0.015, 0.035),
                    curl=random.uniform(0.018, 0.045),
                )

    # A small crown of upward sprays closes the point beneath the star.
    for index in range(34):
        angle = index * golden_angle
        radial = Vector((math.cos(angle), math.sin(angle), 0.0))
        direction = radial * 0.3 + Vector((0.0, 0.0, 1.0))
        builders[index % 5].add_folded_blade(
            Vector((radial.x * 0.015, radial.y * 0.015, 5.35 + random.uniform(-0.02, 0.07))),
            direction,
            random.uniform(0.18, 0.33),
            random.uniform(0.065, 0.105),
            fold=0.02,
            curl=0.03,
        )

    total_faces = sum(len(builder.faces) for builder in builders)
    for index, builder in enumerate(builders):
        builder.to_object(f"Fir sprays {index + 1}", greens[index], collection)
    print(f"[tree] foliage blades: {total_faces // 8}, faces/surfaces: {total_faces}")


def add_curve_spiral(name, positions, radius, mat, collection):
    curve = bpy.data.curves.new(name + " Curve", "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    curve.resolution_u = 12
    spline = curve.splines.new("POLY")
    spline.points.add(len(positions) - 1)
    for point, co in zip(spline.points, positions):
        point.co = (co.x, co.y, co.z, 1.0)
    curve.materials.append(mat)
    obj = bpy.data.objects.new(name, curve)
    collection.objects.link(obj)
    return obj


def add_ico_instance(name, mesh, mat, location, radius, collection, squash=1.0):
    obj = bpy.data.objects.new(name, mesh.copy())
    obj.location = location
    obj.scale = (radius, radius, radius * squash)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def move_to_collection(obj, collection):
    for target in list(obj.users_collection):
        target.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def local_cylinder(name, parent, start, end, radius, mat, collection, vertices=10):
    start = Vector(start)
    end = Vector(end)
    direction = end - start
    midpoint = (start + end) * 0.5
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=direction.length)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = midpoint
    obj.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return move_to_collection(obj, collection)


def local_box(name, parent, location, scale, mat, collection, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = location
    obj.scale = scale
    obj.data.materials.append(mat)
    if bevel > 0:
        modifier = obj.modifiers.new("Soft edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 2
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    return move_to_collection(obj, collection)


def local_loop(name, parent, location, major_radius, minor_radius, mat, collection, rotation=(math.pi / 2, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major_radius, minor_radius=minor_radius, major_segments=18, minor_segments=8)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return move_to_collection(obj, collection)


def decoration_anchor(angle, z, radial_scale=0.93, push=0.055):
    t = max(0.0, min(1.0, (z - 0.58) / 4.93))
    radius = envelope(t) * radial_scale + push
    return Vector((math.cos(angle) * radius, math.sin(angle) * radius, z))


def make_empty(name, location, rotation_z, collection, tilt_x=0.0, tilt_y=0.0):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.1
    obj.location = location
    obj.rotation_euler = (tilt_x, tilt_y, rotation_z + math.pi / 2)
    collection.objects.link(obj)
    return obj


def build_mixed_decorations(collection, gold_wire):
    # Shared ribbon, metal and frosting materials.
    burgundy = material("Gift wrap burgundy", (0.34, 0.012, 0.025), metallic=0.18, roughness=0.32, coat=0.28)
    forest = material("Gift wrap forest", (0.018, 0.18, 0.105), metallic=0.12, roughness=0.34, coat=0.26)
    midnight = material("Gift wrap midnight", (0.025, 0.07, 0.22), metallic=0.28, roughness=0.28, coat=0.34)
    ivory = material("Gift wrap ivory", (0.72, 0.55, 0.3), metallic=0.12, roughness=0.38, coat=0.18)
    red_ribbon = material("Red satin ribbon", (0.63, 0.018, 0.035), metallic=0.18, roughness=0.24, coat=0.45)
    gold_ribbon = material("Gold satin ribbon", (0.8, 0.36, 0.055), metallic=0.38, roughness=0.2, coat=0.45)
    cream_ribbon = material("Cream satin ribbon", (0.82, 0.64, 0.36), metallic=0.22, roughness=0.24, coat=0.35)
    velvet = material("Velvet bow", (0.38, 0.022, 0.04), metallic=0.0, roughness=0.7)
    candy_red = material("Candy cane red", (0.72, 0.015, 0.025), metallic=0.08, roughness=0.25, coat=0.45)
    candy_white = material("Candy cane white", (0.87, 0.77, 0.57), metallic=0.02, roughness=0.3, coat=0.35)
    snow_gold = material("Snowflake champagne", (0.88, 0.64, 0.28), metallic=0.52, roughness=0.22, emission=(0.78, 0.43, 0.12), strength=0.45)

    # Nine miniature wrapped gifts with crossed satin ribbons and real bow loops.
    wrap_options = [
        (burgundy, gold_ribbon), (forest, cream_ribbon), (midnight, gold_ribbon),
        (ivory, red_ribbon), (burgundy, cream_ribbon), (forest, red_ribbon),
        (midnight, cream_ribbon), (ivory, gold_ribbon), (forest, gold_ribbon),
    ]
    gift_specs = [
        (-2.38, 1.18, 0.23, 0.17), (-1.96, 1.72, 0.20, 0.15), (-1.58, 2.48, 0.25, 0.19),
        (-1.22, 1.43, 0.21, 0.16), (-0.84, 3.02, 0.23, 0.18), (-0.49, 1.96, 0.20, 0.15),
        (-0.08, 2.67, 0.24, 0.18), (0.34, 1.30, 0.21, 0.16), (2.72, 2.05, 0.22, 0.17),
    ]
    for index, (angle, z, width, height) in enumerate(gift_specs):
        wrap, ribbon = wrap_options[index]
        width *= 1.18
        height *= 1.14
        depth = 0.128 + (index % 3) * 0.014
        anchor = decoration_anchor(angle, z, 0.93, 0.125)
        parent = make_empty(f"Mini gift {index + 1:02d}", anchor, angle, collection, random.uniform(-0.18, 0.18), random.uniform(-0.08, 0.08))
        local_box(f"Gift {index + 1} box", parent, (0, 0, 0), (width, depth, height), wrap, collection, bevel=0.025)
        local_box(f"Gift {index + 1} vertical ribbon", parent, (0, -depth * 0.04, 0), (width * 0.17, depth * 1.08, height * 1.04), ribbon, collection, bevel=0.01)
        local_box(f"Gift {index + 1} horizontal ribbon", parent, (0, -depth * 0.05, -height * 0.06), (width * 1.035, depth * 1.1, height * 0.17), ribbon, collection, bevel=0.01)
        # Two small looped bow ears sit on the surface facing the viewer.
        loop_radius = width * 0.15
        local_loop(f"Gift {index + 1} bow left", parent, (-loop_radius * 0.78, -depth * 0.61, height * 0.39), loop_radius, loop_radius * 0.29, ribbon, collection, rotation=(math.pi / 2, 0, -0.23))
        local_loop(f"Gift {index + 1} bow right", parent, (loop_radius * 0.78, -depth * 0.61, height * 0.39), loop_radius, loop_radius * 0.29, ribbon, collection, rotation=(math.pi / 2, 0, 0.23))

    # Six striped candy canes, assembled from alternating glossy segments.
    cane_specs = [(-2.18, 1.05, 1.0), (-1.72, 2.15, 1.08), (-1.33, 3.35, 0.9), (-0.96, 1.62, 1.03), (-0.57, 2.82, 0.92), (-0.17, 4.12, 0.88)]
    for index, (angle, z, scale) in enumerate(cane_specs):
        scale *= 0.77
        anchor = decoration_anchor(angle, z, 0.96, 0.075)
        parent = make_empty(f"Candy cane {index + 1:02d}", anchor, angle, collection, random.uniform(-0.12, 0.12), random.uniform(-0.13, 0.13))
        path = [Vector(((0.0), 0.0, -0.24 * scale)), Vector((0.0, 0.0, 0.20 * scale))]
        for step in range(1, 11):
            theta = math.pi - step * math.pi / 10
            path.append(Vector((0.075 * scale + math.cos(theta) * 0.075 * scale, 0.0, 0.20 * scale + math.sin(theta) * 0.075 * scale)))
        path.extend([Vector((0.15 * scale, 0.0, 0.13 * scale)), Vector((0.15 * scale, 0.0, 0.02 * scale))])
        for segment, (start, end) in enumerate(zip(path[:-1], path[1:])):
            local_cylinder(f"Candy {index + 1} stripe {segment:02d}", parent, start, end, 0.027 * scale, candy_red if segment % 2 == 0 else candy_white, collection, vertices=10)

    # Six-winged snowflakes built from slender metallic arms.
    snow_specs = [(-2.03, 3.78, 0.14), (-1.44, 1.06, 0.15), (-0.72, 1.43, 0.13), (-0.31, 3.34, 0.145), (0.15, 2.12, 0.13)]
    for index, (angle, z, size) in enumerate(snow_specs):
        size *= 0.84
        anchor = decoration_anchor(angle, z, 0.97, 0.085)
        parent = make_empty(f"Snowflake {index + 1:02d}", anchor, angle, collection, 0.0, 0.0)
        for arm in range(6):
            theta = arm * math.pi / 3
            direction = Vector((math.cos(theta), 0.0, math.sin(theta)))
            tip = direction * size
            local_cylinder(f"Snowflake {index + 1} arm {arm}", parent, (0, 0, 0), tip, 0.012, snow_gold, collection, vertices=8)
            branch_root = direction * (size * 0.62)
            for side in (-1, 1):
                branch_theta = theta + side * 0.72
                branch_tip = branch_root + Vector((math.cos(branch_theta), 0.0, math.sin(branch_theta))) * (size * 0.32)
                local_cylinder(f"Snowflake {index + 1} twig", parent, branch_root, branch_tip, 0.009, snow_gold, collection, vertices=8)

    # Velvet bows, small stars, and bells fill the remaining spaces with recognisable silhouettes.
    bow_specs = [(-1.82, 3.13, 0.105), (-1.08, 2.28, 0.12), (-0.67, 3.7, 0.105), (-0.25, 1.56, 0.11)]
    for index, (angle, z, size) in enumerate(bow_specs):
        size *= 0.8
        anchor = decoration_anchor(angle, z, 0.98, 0.08)
        parent = make_empty(f"Velvet bow {index + 1:02d}", anchor, angle, collection)
        local_loop(f"Velvet bow {index + 1} left", parent, (-size * 0.7, 0, 0), size, size * 0.28, velvet, collection, rotation=(math.pi / 2, 0, -0.28))
        local_loop(f"Velvet bow {index + 1} right", parent, (size * 0.7, 0, 0), size, size * 0.28, velvet, collection, rotation=(math.pi / 2, 0, 0.28))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=size * 0.52)
        knot = bpy.context.object
        knot.name = f"Velvet bow {index + 1} knot"
        knot.parent = parent
        knot.location = (0, -0.035, 0)
        knot.scale = (0.8, 0.55, 1.0)
        knot.data.materials.append(velvet)
        for polygon in knot.data.polygons:
            polygon.use_smooth = True
        move_to_collection(knot, collection)

    star_specs = [(-2.27, 2.37, 0.105), (-1.62, 4.08, 0.10), (-1.05, 1.08, 0.11), (-0.48, 3.23, 0.105), (-0.12, 4.25, 0.09)]
    for index, (angle, z, size) in enumerate(star_specs):
        size *= 0.9
        anchor = decoration_anchor(angle, z, 0.985, 0.08)
        parent = make_empty(f"Gold star {index + 1:02d}", anchor, angle, collection, random.uniform(-0.15, 0.15), random.uniform(-0.15, 0.15))
        points = []
        for vertex in range(10):
            theta = math.pi / 2 + vertex * math.pi / 5
            radius = size if vertex % 2 == 0 else size * 0.43
            points.append(Vector((math.cos(theta) * radius, -0.026, math.sin(theta) * radius + size * 0.28)))
            points.append(Vector((math.cos(theta) * radius, 0.026, math.sin(theta) * radius + size * 0.28)))
        mesh = bpy.data.meshes.new(f"Gold star {index + 1} Mesh")
        vertices = [(p.x, p.y, p.z) for p in points]
        faces = []
        for arm in range(10):
            nxt = (arm + 1) % 10
            faces.append((arm * 2, arm * 2 + 1, nxt * 2 + 1, nxt * 2))
        faces.append(tuple(arm * 2 for arm in range(10)))
        faces.append(tuple(arm * 2 + 1 for arm in reversed(range(10))))
        mesh.from_pydata(vertices, [], faces)
        mesh.materials.append(gold_wire)
        mesh.update()
        obj = bpy.data.objects.new(f"Gold star {index + 1:02d}", mesh)
        obj.parent = parent
        collection.objects.link(obj)

    bell_specs = [(-1.75, 2.72, 0.085), (-0.8, 1.18, 0.09), (-0.36, 2.57, 0.08)]
    for index, (angle, z, radius) in enumerate(bell_specs):
        anchor = decoration_anchor(angle, z, 0.985, 0.09)
        parent = make_empty(f"Bell {index + 1:02d}", anchor, angle, collection, random.uniform(-0.12, 0.12), random.uniform(-0.12, 0.12))
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=radius, radius2=radius * 0.42, depth=radius * 1.75)
        bell = bpy.context.object
        bell.name = f"Bell {index + 1} cup"
        bell.parent = parent
        bell.location = (0, 0, 0)
        bell.data.materials.append(gold_wire)
        for polygon in bell.data.polygons:
            polygon.use_smooth = True
        move_to_collection(bell, collection)
        local_loop(f"Bell {index + 1} hanger", parent, (0, 0, radius * 1.0), radius * 0.34, radius * 0.1, gold_wire, collection, rotation=(math.pi / 2, 0, 0))
        local_ico(parent, f"Bell {index + 1} clapper", (0, 0, -radius * 0.96), radius * 0.25, gold_wire, collection)


def local_ico(parent, name, location, radius, mat, collection):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=radius)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = location
    obj.data.materials.append(mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return move_to_collection(obj, collection)


def build_ornaments_and_lights(collection):
    # Trunk and a restrained gold collar just above the ground.
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.14, depth=4.75, location=(0, 0, 2.72))
    trunk = bpy.context.object
    trunk.name = "Tree trunk"
    trunk.data.materials.append(material("Warm bark", (0.095, 0.038, 0.016), roughness=0.78))
    for target in list(trunk.users_collection):
        target.objects.unlink(trunk)
    collection.objects.link(trunk)

    gold_wire = material("Antique gold wire", (0.56, 0.27, 0.055), metallic=0.78, roughness=0.26, emission=(0.55, 0.2, 0.025), strength=0.25)
    light_warm = material("Warm fairy glow", (1.0, 0.32, 0.055), emission=(1.0, 0.28, 0.035), strength=11.0, roughness=0.25)
    light_pearl = material("Pearl fairy glow", (1.0, 0.72, 0.36), emission=(1.0, 0.63, 0.28), strength=8.0, roughness=0.22)
    light_coral = material("Coral fairy glow", (1.0, 0.12, 0.055), emission=(1.0, 0.08, 0.028), strength=9.0, roughness=0.25)

    build_mixed_decorations(collection, gold_wire)

    # Two softly spiraling gold threads: one carries fairylights, the other catches warm highlights.
    points_main = []
    points_second = []
    steps = 220
    for i in range(steps):
        u = i / (steps - 1)
        t = 0.09 + u * 0.77
        z = 0.7 + t * 4.93
        base_radius = envelope(t) * 0.94 + 0.045
        a1 = u * math.tau * 4.65 + 0.6
        a2 = u * math.tau * 3.85 + 2.15
        points_main.append(Vector((math.cos(a1) * base_radius, math.sin(a1) * base_radius, z)))
        points_second.append(Vector((math.cos(a2) * (base_radius * 0.973), math.sin(a2) * (base_radius * 0.973), z + 0.055)))
    add_curve_spiral("Fairy light string", points_main, 0.012, gold_wire, collection)
    add_curve_spiral("Gold garland", points_second, 0.016, gold_wire, collection)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0)
    shared_sphere = bpy.context.object
    sphere_mesh = shared_sphere.data
    for polygon in sphere_mesh.polygons:
        polygon.use_smooth = True
    bpy.data.objects.remove(shared_sphere, do_unlink=True)

    bulb_count = 60
    for index in range(bulb_count):
        u = (index + 0.35) / bulb_count
        t = 0.09 + u * 0.77
        z = 0.7 + t * 4.93 + random.uniform(-0.018, 0.018)
        radius = envelope(t) * 0.96 + 0.065
        angle = u * math.tau * 4.65 + 0.6
        pos = (math.cos(angle) * radius, math.sin(angle) * radius, z)
        roll = random.random()
        mat = light_coral if roll < 0.09 else light_pearl if roll < 0.31 else light_warm
        add_ico_instance(f"Fairy bulb {index + 1:02d}", sphere_mesh, mat, pos, random.uniform(0.028, 0.041), collection)

    # Glass baubles in a coherent burgundy, champagne and antique-gold palette.
    bauble_mats = [
        material("Bauble burgundy", (0.34, 0.012, 0.025), metallic=0.48, roughness=0.13, coat=0.7),
        material("Bauble antique gold", (0.72, 0.34, 0.075), metallic=0.88, roughness=0.16, coat=0.55),
        material("Bauble champagne", (0.74, 0.55, 0.29), metallic=0.62, roughness=0.2, coat=0.5),
        material("Bauble forest glass", (0.035, 0.28, 0.17), metallic=0.55, roughness=0.1, coat=0.8),
        material("Bauble midnight glass", (0.035, 0.09, 0.30), metallic=0.58, roughness=0.13, coat=0.8),
    ]
    bauble_count = 15
    for index in range(bauble_count):
        u = (index + 0.5) / bauble_count
        z = 0.93 + 4.0 * u
        t = (z - 0.58) / 4.93
        angle = index * GOLDEN_ANGLE + random.uniform(-0.22, 0.22)
        r = envelope(t) * random.uniform(0.91, 1.01) + random.uniform(0.02, 0.08)
        radius = random.uniform(0.09, 0.13) * (1.0 - 0.16 * t)
        mat_roll = random.random()
        mat = bauble_mats[0] if mat_roll < 0.28 else bauble_mats[1] if mat_roll < 0.52 else bauble_mats[2] if mat_roll < 0.68 else bauble_mats[3] if mat_roll < 0.86 else bauble_mats[4]
        pos = (math.cos(angle) * r, math.sin(angle) * r, z)
        add_ico_instance(f"Bauble {index + 1:02d}", sphere_mesh, mat, pos, radius, collection, squash=0.94)

    return sphere_mesh, gold_wire, light_warm


def build_star(collection):
    outer = 0.31
    inner = 0.135
    thickness = 0.075
    z_center = 5.87
    rim = []
    for i in range(10):
        angle = math.pi / 2 + i * math.pi / 5
        radius = outer if i % 2 == 0 else inner
        rim.append((math.cos(angle) * radius, z_center + math.sin(angle) * radius))
    verts = [(0.0, -thickness / 2, z_center)]
    verts.extend((x, -thickness / 2, z) for x, z in rim)
    verts.append((0.0, thickness / 2, z_center))
    verts.extend((x, thickness / 2, z) for x, z in rim)
    faces = []
    # Front and back fans around a shared center give a clean watertight star for beveling.
    for i in range(10):
        nxt = (i + 1) % 10
        faces.append((0, 1 + nxt, 1 + i))
        faces.append((11, 12 + i, 12 + nxt))
        faces.append((1 + i, 1 + nxt, 12 + nxt, 12 + i))
    mesh = bpy.data.meshes.new("Star Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Christmas star", mesh)
    collection.objects.link(obj)
    mat = material("Star gold", (1.0, 0.42, 0.055), metallic=0.72, roughness=0.2, emission=(1.0, 0.34, 0.035), strength=2.35)
    obj.data.materials.append(mat)
    bevel = obj.modifiers.new("Soft star edges", "BEVEL")
    bevel.width = 0.025
    bevel.segments = 3
    return obj


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def add_area_light(name, location, target, color, energy, size, collection):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.color = color
    data.shape = "DISK"
    data.size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    look_at(obj, target)
    collection.objects.link(obj)
    return obj


def build_stage(collection, sphere_mesh, light_warm):
    # Ground and deep-green backdrop keep the tree luminous without turning the image black.
    ground_mat = material("Deep green velvet ground", (0.01, 0.035, 0.028), roughness=0.86)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground = bpy.context.object
    ground.name = "Ground"
    ground.data.materials.append(ground_mat)
    for target in list(ground.users_collection):
        target.objects.unlink(ground)
    collection.objects.link(ground)

    backdrop_mat = material("Night green backdrop", (0.004, 0.018, 0.015), roughness=0.95)
    bpy.ops.mesh.primitive_plane_add(size=36, location=(0, 7.0, 3.0), rotation=(math.radians(90), 0, 0))
    backdrop = bpy.context.object
    backdrop.name = "Backdrop"
    backdrop.data.materials.append(backdrop_mat)
    for target in list(backdrop.users_collection):
        target.objects.unlink(backdrop)
    collection.objects.link(backdrop)

    # Out-of-focus lights and a light dusting of snow add depth behind the tree.
    bokeh_mats = [
        material("Bokeh amber", (1.0, 0.25, 0.035), emission=(1.0, 0.22, 0.025), strength=2.4),
        material("Bokeh mint", (0.15, 0.8, 0.56), emission=(0.12, 0.7, 0.48), strength=1.7),
        material("Bokeh pearl", (0.9, 0.72, 0.42), emission=(0.9, 0.62, 0.3), strength=1.8),
    ]
    for i in range(48):
        side = -1 if i % 2 else 1
        x = side * random.uniform(1.95, 4.4)
        z = random.uniform(0.65, 6.15)
        y = random.uniform(2.4, 5.9)
        radius = random.uniform(0.022, 0.062)
        mat = bokeh_mats[i % 3]
        add_ico_instance(f"Bokeh {i + 1:02d}", sphere_mesh, mat, (x, y, z), radius, collection)

    snow_mat = material("Snow dust", (0.83, 0.9, 0.85), emission=(0.5, 0.62, 0.55), strength=0.45, roughness=0.65)
    for i in range(58):
        angle = random.uniform(0, math.tau)
        r = random.uniform(0.45, 3.5)
        x = math.cos(angle) * r
        y = random.uniform(-3.2, 2.2)
        z = random.uniform(0.2, 6.3)
        add_ico_instance(f"Snow speck {i + 1:02d}", sphere_mesh, snow_mat, (x, y, z), random.uniform(0.008, 0.021), collection)


def build_lighting(collection):
    # Warm key, teal rim, champagne side fill, and a low warm pool.
    add_area_light("Warm key", (-4.7, -5.5, 7.2), (0, 0, 3.1), (1.0, 0.55, 0.26), 1050, 4.6, collection)
    add_area_light("Teal rim", (4.8, 2.2, 6.2), (0, 0, 3.0), (0.16, 0.55, 0.72), 920, 4.0, collection)
    add_area_light("Champagne fill", (3.4, -4.8, 3.2), (0, 0, 2.7), (1.0, 0.66, 0.36), 510, 4.2, collection)
    add_area_light("Green back rim", (-4.4, 2.4, 3.9), (0, 0, 2.4), (0.12, 0.64, 0.35), 640, 3.8, collection)
    add_area_light("Ground pool", (0, -1.0, 0.22), (0, -0.5, 0.3), (1.0, 0.44, 0.17), 210, 3.0, collection)

    star_data = bpy.data.lights.new("Star warm halo", "POINT")
    star_data.energy = 36
    star_data.color = (1.0, 0.47, 0.14)
    star_data.shadow_soft_size = 0.45
    star_light = bpy.data.objects.new("Star warm halo", star_data)
    star_light.location = (0, 0, 5.9)
    collection.objects.link(star_light)


def setup_camera_and_render(scene, collection):
    camera_data = bpy.data.cameras.new("Camera")
    camera = bpy.data.objects.new("Camera", camera_data)
    camera.location = (0.0, -12.2, 3.35)
    camera_data.lens = 62
    camera_data.sensor_width = 36
    camera_data.dof.use_dof = True
    camera_data.dof.focus_distance = 12.25
    camera_data.dof.aperture_fstop = 5.2
    look_at(camera, (0.0, 0.0, 3.02))
    collection.objects.link(camera)
    scene.camera = camera

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 72
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 2
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 1250
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.render.filepath = os.path.join(RENDER_DIR, "christmas-tree-preview.png")
    scene.render.image_settings.color_depth = "8"
    scene.render.film_transparent = False

    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.35

    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.003, 0.016, 0.013, 1.0)
    background.inputs["Strength"].default_value = 0.22

    # Soft optical bloom around fairylights and the star.
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    render_layers = tree.nodes.new("CompositorNodeRLayers")
    glare = tree.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    glare.threshold = 1.25
    glare.size = 7
    glare.mix = -0.84
    composite = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(render_layers.outputs["Image"], glare.inputs["Image"])
    tree.links.new(glare.outputs["Image"], composite.inputs["Image"])


def render_web_asset(scene, collection):
    # The website needs only the tree itself: all studio scenery is hidden and the film is transparent.
    hidden_prefixes = ("Ground", "Backdrop", "Bokeh ", "Snow speck ")
    for obj in collection.objects:
        if obj.name.startswith(hidden_prefixes):
            obj.hide_render = True
    scene.render.film_transparent = True
    scene.cycles.samples = 64
    scene.render.filepath = os.path.join(RENDER_DIR, "christmas-tree-web.png")
    scene.camera.data.dof.aperture_fstop = 7.5
    bpy.ops.render.render(write_still=True)
    print(f"[tree] rendered transparent web asset: {scene.render.filepath}")


def main():
    reset_scene()
    scene = bpy.context.scene
    collection = bpy.data.collections.new("Christmas Tree Studio")
    scene.collection.children.link(collection)
    greens = make_green_materials()
    build_fir(collection, greens)
    sphere_mesh, gold_wire, light_warm = build_ornaments_and_lights(collection)
    build_star(collection)
    build_stage(collection, sphere_mesh, light_warm)
    build_lighting(collection)
    setup_camera_and_render(scene, collection)
    blend_path = os.path.join(ROOT, "blender", "christmas_tree.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.render.render(write_still=True)
    print(f"[tree] saved scene: {blend_path}")
    print(f"[tree] rendered preview: {scene.render.filepath}")
    render_web_asset(scene, collection)


if __name__ == "__main__":
    main()
