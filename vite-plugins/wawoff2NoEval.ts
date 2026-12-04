import type { Plugin } from 'vite';

/**
 * Makes wawoff2 (WOFF2 compress/decompress) work in the browser build under a CSP
 * without 'unsafe-eval'. Its Emscripten/embind glue has three problems there:
 *  - createNamedFunction builds a named wrapper with `new Function`; a computed
 *    property gives the same name without generating code.
 *  - craftInvokerFunction builds each exported function's wrapper as a code string.
 *    It is replaced with the closure-based equivalent Emscripten emits for
 *    DYNAMIC_EXECUTION=0.
 *  - The glue sets `module.exports = Module` only inside its Node branch, so a browser
 *    bundle got an empty object back and compress()/decompress() waited forever for a
 *    runtime that had nowhere to report. The patch exports Module everywhere.
 * patchWawoff2Binding throws if a pattern disappears, so an upgrade fails the build
 * instead of silently breaking font conversion.
 */

export const WAWOFF2_BINDING = /wawoff2[\\/]build[\\/](?:compress|decompress)_binding\.js$/;

const NAMED_FUNCTION = /return new Function\("body"[\s\S]*?\)\(body\)\}/;
const INVOKER =
  /function craftInvokerFunction\(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc\)\{[\s\S]*?return invokerFunction\}/;

const NAMED_FUNCTION_NO_EVAL =
  'return {[name]:function(){"use strict";return body.apply(this,arguments)}}[name]}';

const INVOKER_NO_EVAL = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
var argCount=argTypes.length;
if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!")}
var isClassMethodFunc=argTypes[1]!==null&&classType!==null;
var needsDestructorStack=false;
for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}
var returns=argTypes[0].name!=="void";
var expected=argCount-2;
return function(){
if(arguments.length!==expected){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected+" args!")}
var destructors=needsDestructorStack?[]:null;
var thisWired;
var wired=[];
if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this)}
for(var a=0;a<expected;++a){wired.push(argTypes[a+2].toWireType(destructors,arguments[a]))}
var invokeArgs=[cppTargetFunc];
if(isClassMethodFunc){invokeArgs.push(thisWired)}
for(var b=0;b<expected;++b){invokeArgs.push(wired[b])}
var rv=cppInvokerFunc.apply(null,invokeArgs);
if(needsDestructorStack){runDestructors(destructors)}else{
for(var d=isClassMethodFunc?1:2;d<argTypes.length;++d){var param=d===1?thisWired:wired[d-2];if(argTypes[d].destructorFunction!==null){argTypes[d].destructorFunction(param)}}}
if(returns){return argTypes[0].fromWireType(rv)}
}}`;

/** Returns the binding source with the eval helpers replaced and Module exported. */
export function patchWawoff2Binding(code: string): string {
  if (!NAMED_FUNCTION.test(code) || !INVOKER.test(code)) {
    throw new Error('wawoff2 eval helpers not found; update vite-plugins/wawoff2NoEval.ts.');
  }
  return code
    .replace(NAMED_FUNCTION, NAMED_FUNCTION_NO_EVAL)
    .replace(INVOKER, () => INVOKER_NO_EVAL)
    .concat('\nmodule.exports = Module;\n');
}

export function noEvalWawoff2Plugin(): Plugin {
  return {
    name: 'zeroegress-no-eval-wawoff2',
    enforce: 'pre',
    transform(code, id) {
      if (!WAWOFF2_BINDING.test(id.split('?')[0])) return null;
      try {
        return { code: patchWawoff2Binding(code), map: null };
      } catch (err) {
        this.error(`${(err as Error).message} (${id})`);
      }
    },
  };
}
