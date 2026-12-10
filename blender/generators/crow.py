"""Northridge's crows: crow.glb (docs/BLENDER_TODO.md §17.8), the pigeon's contract.

One rigid body (parented to the armature object `crow`) plus a 2-bone rig, `wing.L` and
`wing.R`, each carrying one wing, folded along the back at rest. `Flap` (0.25 s loop) spreads
and beats them. Origin on the ground under the feet, beak toward game +Z (Blender -Y). Glossy
blue-black, a heavy beak; about 0.5 m beak to tail. Fixed colours only, <= 50 tris. A raven is
the same model drawn bigger.
"""
from pathlib import Path

import bpy

from lib.common import export_glb, hull, key_rotation, material, new_action, parent_to_bone, reset_scene

SHOULDER_Z = 0.19


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    black = material("crow", (34, 36, 48), 0.3)
    wing_mat = material("crow_wing", (44, 48, 66), 0.25)
    beak = material("crow_beak", (22, 22, 24), 0.5)

    arm = bpy.data.armatures.new("crow_rig")
    rig = bpy.data.objects.new("crow", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for side, x in (("L", 1), ("R", -1)):
        b = arm.edit_bones.new(f"wing.{side}")
        b.head, b.tail = (x * 0.055, -0.05, SHOULDER_Z), (x * 0.055, 0.14, SHOULDER_Z)
        b.roll = 0
    bpy.ops.object.mode_set(mode="OBJECT")

    # Sleeker than the pigeon: a long body, the head forward, a long wedge tail.
    body = hull("crow_body", [
        (0, -0.2, 0.25), (0.035, -0.17, 0.23), (-0.035, -0.17, 0.23), (0, -0.15, 0.28),  # head
        (0.075, -0.06, 0.15), (-0.075, -0.06, 0.15), (0.065, -0.07, 0.22), (-0.065, -0.07, 0.22),  # chest
        (0.055, 0.1, 0.13), (-0.055, 0.1, 0.13), (0, 0.06, 0.08),  # belly / rump
        (0.05, 0.28, 0.13), (-0.05, 0.28, 0.13), (0, 0.28, 0.15),  # tail tip
    ], black)
    bill = hull("crow_beak", [(0, -0.29, 0.235), (0.02, -0.19, 0.25), (-0.02, -0.19, 0.25), (0, -0.19, 0.22),
                              (0, -0.2, 0.265)], beak)
    legs = hull("crow_legs", [(0.03, 0.0, 0.0), (-0.03, 0.0, 0.0), (0, 0.02, 0.1), (0, -0.04, 0.0)], beak)
    for p in (body, bill, legs):
        p.parent = rig
    parts = [body, bill, legs]
    for side, x in (("L", 1), ("R", -1)):
        wing = hull(f"crow_wing.{side}", [(x * 0.055, -0.05, SHOULDER_Z), (x * 0.08, -0.03, SHOULDER_Z - 0.01),
                                          (x * 0.065, 0.24, SHOULDER_Z - 0.04), (x * 0.055, 0.09, SHOULDER_Z + 0.02)],
                    wing_mat)
        parent_to_bone(wing, rig, f"wing.{side}")
        parts.append(wing)

    new_action(rig, "Flap")
    for f, beat in ((0, 45), (3, -35), (6, 45)):
        key_rotation(rig, "wing.L", f, x=beat, z=-90)
        key_rotation(rig, "wing.R", f, x=beat, z=90)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.rotation_euler = (0, 0, 0)

    export_glb(out_dir / "crow.glb", [rig, *parts])
