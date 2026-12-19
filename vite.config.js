export default ({mode})=>({base:'./',envDir:false,define:{__BASIC__:JSON.stringify(mode==='basic')},
 build:{outDir:mode==='basic'?'dist-basic':'dist',sourcemap:false}})
