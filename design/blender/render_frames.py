import bpy
from pathlib import Path
scene = bpy.context.scene
scene.render.image_settings.file_format = "PNG"
folder = Path("/tmp/radar-onboarding-frames")
folder.mkdir(parents=True, exist_ok=True)
scene.render.filepath = str(folder / "frame_")
bpy.ops.render.render(animation=True)
