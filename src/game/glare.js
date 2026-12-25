// Блик солнца на машине: ослабляем только прямое отражение источников света и не даём ему слепить. Отражение неба не меняется.
export function softSun(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('vec3 totalSpecular = reflectedLight.directSpecular', `reflectedLight.directSpecular *= 0.6 / (1.0 + 0.55 * max(reflectedLight.directSpecular.r, reflectedLight.directSpecular.g));
      vec3 totalSpecular = reflectedLight.directSpecular`)
      .replace('( clearcoatSpecularDirect + clearcoatSpecularIndirect )', '( clearcoatSpecularDirect * 0.5 / ( 1.0 + 0.5 * clearcoatSpecularDirect.r ) + clearcoatSpecularIndirect )');
  };
  return mat;
}
