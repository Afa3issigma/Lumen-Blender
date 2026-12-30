// Run on Ripple-HD.lumen. The originals remain visible.
for (const name of ["@Ripple", "@Brass handle", "@Stopper"]) {
  lumen.generateLODs(name, { levels: [1, 0.65, 0.3, 0.1] });
}
