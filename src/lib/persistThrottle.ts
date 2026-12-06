/**
 * Escritura "leading + trailing" para persistencias que se disparan en ráfagas.
 *
 * La primera escritura tras un periodo de calma es sincrónica (quien guarde una sola vez —un click,
 * un test, el cierre de la app— ve el dato persistido de inmediato). Las escrituras en ráfaga
 * (arrastrar el divisor de paneles, arrastrar un deslizador) se consolidan en una sola escritura
 * diferida, en vez de serializar el estado completo en cada movimiento del puntero.
 *
 * Al descargar o recargar la página lo pendiente se escribe antes de cerrar.
 */
export function createThrottledWriter(write: () => void, ms = 400): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  const flush = () => {
    last = Date.now();
    write();
  };
  // fuera del navegador (tests de Node) no hay ventana que descargar
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
  }
  return () => {
    if (Date.now() - last >= ms) {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      flush();
      return;
    }
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      flush();
    }, ms);
  };
}
