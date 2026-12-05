// PDF navigation is handled by the extension's bundled PDF.js reader.
var readAloudDoc = {
  getCurrentIndex() { throw new Error(JSON.stringify({code: "error_ajax_pdf"})) },
  getTexts() { throw new Error(JSON.stringify({code: "error_ajax_pdf"})) },
}
