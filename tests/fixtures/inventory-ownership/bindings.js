const Box = 1,
  fn = () => 1;
const { other: alias } = {};
function* stream() {
  const local = 1;
}
class View {
  renderField = () => 1;
  #internal = () => 2;
}
module.exports = { renamed: fn };
module.exports.Stream = stream;
function shadow(exports) {
  exports.Box = Box;
}
