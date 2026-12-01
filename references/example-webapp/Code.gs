function doGet() {
  var out = HtmlService.createHtmlOutputFromFile('Index');
  return out.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function add(a, b) {
  return Number(a) + Number(b);
}
