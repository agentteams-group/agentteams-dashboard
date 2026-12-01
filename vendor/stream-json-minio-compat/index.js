import parser from 'stream-json-secure/jsonl/parser.js';

// MinIO 8 imports the historical CommonJS entry and calls `.make()`. The
// secure stream-json 3.x parser exposes the same pipeline through `asStream`.
const compatibleParser = options => parser(options);
compatibleParser.make = options => parser.asStream(options);
compatibleParser.checkedParse = (input, reviver, errorIndicator) => {
  try {
    return JSON.parse(input, reviver);
  } catch (error) {
    if (typeof errorIndicator === 'function') return errorIndicator(error, input, reviver);
  }
  return errorIndicator;
};
compatibleParser.parser = parser;
compatibleParser.jsonlParser = parser.jsonlParser;
compatibleParser.asStream = parser.asStream;
compatibleParser.asWebStream = parser.asWebStream;

export default compatibleParser;
export { compatibleParser };
