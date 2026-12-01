/*
 * three.js queries every program's link status/info-log the moment it is first used
 * (renderer.debug.checkShaderErrors). That call blocks the main thread until the driver has
 * finished linking — which cancels most of the benefit of KHR_parallel_shader_compile.
 * The shaders are fixed and verified, so production skips the check
 * (add ?fastshaders to a dev URL to measure it there).
 */
export function tuneRenderer(gl) {
  if (import.meta.env.PROD || (typeof location !== 'undefined' && /fastshaders/.test(location.search))) gl.debug.checkShaderErrors = false
}
