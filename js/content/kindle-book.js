
var readAloudDoc = location.pathname.startsWith("/sample/") ? new KindleSample() : new KindleDoc()


function KindleDoc() {
  this.getCurrentIndex = () => 0
  this.getTexts = () => {
    throw new Error("此书页只有图片，无法直接提取文字。请先使用自己的 OCR 工具识别，再朗读识别结果。")
  }
}

function KindleSample() {
  this.getCurrentIndex = function() {
    return 0
  }

  this.getTexts = function(index) {
    return index == 0 ? getTexts() : null
  }

  function getTexts() {
    const elems = $("#kr-renderer").find("div[data-pid]").get()
      .filter(el => el.firstChild && el.firstChild.tagName != "DIV")
    const index = elems.findIndex(el => el.getBoundingClientRect().top > 100)
    return elems.slice(index)
      .map(getInnerText)
      .filter(text => /[\p{L}\p{Nl}\p{Nd}]/u.test(text))
  }
}
