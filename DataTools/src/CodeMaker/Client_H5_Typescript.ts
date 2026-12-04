import { getManualCodeInfo, genManualAreaCode, hasManualAreaCode, getRawManualAreaCode } from "../MenualCodeHelper.js";
const path: typeof import("path") = nodeRequire("path");

/**
 * 类中普通属性的定义
 */
const cPros = [] as string[];
/**
 * 局部数据的定义，只做类型声明，由客户端在 decode 中自行解析
 */
const cLocal = [] as string[];
/**
 * 通过服务端协议获得的数据的定义
 */
const cSData = [] as string[];

let _cfg: GlobalCfg;
let _fcfg: FileConfig;
let cdict: { [index: string]: string };
/**
 * 不带扩展名的输出文件路径
 */
let _outFilePath: string;
let cfilePackage: string;
let cSuper: string;
let cInterfaces: string[];
let clientMainKey: string;
let cMainKeyType: string;
let useESModule: boolean;
let className: string;
/**
 * 生成的是 class 还是 interface
 */
let isClass: boolean;

function addProperty(define: ProDefine, checker: TypeChecker, descs: string[]) {
    let proA = [`/**`];
    descs.forEach(line => {
        if (line) {
            proA.push(` * ${line}  `);
        }
    });
    proA.push(` */`);
    proA.push(`${define.name}: ${checker.type};`);

    switch (define.client) {
        case ProType.Common:
            proA.forEach(line => {
                cPros.push(line);
            });
            break;
        case ProType.Local:
            proA.forEach(line => {
                cLocal.push(line);
            });
            break;
        case ProType.ServerWithJSON:
            proA.forEach(line => {
                cSData.push(line);
            });
            break;
    }
    if (define.name == clientMainKey) {
        cMainKeyType = checker.idx == TypeCheckerIndex.Number ? "number" : "string";
    }
}

function flash(): CodeFlashResult {
    let createTime = new Date().format("yyyy-MM-dd HH:mm:ss");
    let hasDecode = !!cLocal.length || !!hasManualAreaCode("$decode", cdict);
    let isCls = hasDecode || !!cSuper;
    if (!isCls) {
        let area2 = getRawManualAreaCode("$area2", cdict);
        if (area2) {
            // 检查area2中，是否出现 #12 提到的
            // 必须生成class的情况有：
            // 1. 有赋值的情况
            // 2. 有 getter  setter的情况
            // 3. 以及有方法的情况
            isCls = hasClassCode(area2);
        }
    }
    if (_fcfg.cInstanceType == CfgInstanceType.Class) {//配置中写了是class，不做判断，强制按class解析
        isCls = true;
    }
    isClass = isCls;

    let classHead: string;
    let modName = _cfg.clientModule || `jy.${_cfg.project}`;
    let namespace = "namespace";
    if (isCls) {
        classHead = `export class ${className}${cSuper ? " extends " + cSuper : ""}${cInterfaces.length ? " implements " + cInterfaces.join(",") : ""}`;
    } else {
        if (useESModule) {
            classHead = `interface ${className}${cInterfaces.length ? " extends " + cInterfaces.join(",") : ""}`
        } else {
            namespace = "declare namespace";
            classHead = `export interface ${className}${cInterfaces.length ? " extends " + cInterfaces.join(",") : ""}`
        }
    }
    let outlines = [
        `/**`,
        `* 由junyouH5数据生成工具，从${_fcfg.path}生成`,
        `* 创建时间：${createTime}`,
        `**/`,
    ]
    if (!useESModule) {
        outlines.push(
            `${namespace} ${modName} {`,
            `\t${genManualAreaCode("$area1", cdict, "\t")}`,
        )
    }
    let hasCfgClass: boolean;
    if (cPros.length || cLocal.length || hasDecode) {
        hasCfgClass = true;
        outlines.push(
            `\t${classHead} {`,
            `\t\t${cPros.join("\n\t\t")}`,
            `\t\t${genManualAreaCode("$area2", cdict, `\t\t`)}`,
        )
        if (hasDecode) {
            outlines.push(
                `\t\tpublic decode(${cLocal.length ? `local: Local` : ""}) {`,
                `\t\t\t${genManualAreaCode("$decode", cdict, `\t\t\t`)}`,
                `\t\t}`
            )
        }
        outlines.push(
            `\t}`
        )
        if (cLocal.length) {
            outlines.push(
                `\tinterface Local{`,
                `\t\t${cLocal.join("\n\t\t")}`,
                `\t}`,
            )
        }

        let type: string;
        let modulePrefix = useESModule ? "" : `${modName}.`
        switch (_fcfg.cTableType) {
            case CfgDataType.Array:
                type = `${modulePrefix}${className}[]`;
                break;
            case CfgDataType.ArraySet:
                type = `ArraySet<${modulePrefix}${className}>`;
                break;
            case CfgDataType.Dictionary:
                type = `{ [${clientMainKey}: ${cMainKeyType}]: ${modulePrefix}${className} }`;
                break;
        }
        outlines.push(
            `\t${useESModule ? "" : "export"} interface CfgData {`,
            `\t\t${_fcfg.name}: ${type}`,
            `\t}`,
            `\t${genManualAreaCode("$area3", cdict, `\t`)}`,
        )
    }

    if (cSData.length) {
        outlines.push(
            `\t/**`,
            `\t* 此数据通过服务端协议获得，此处只增加定义`,
            `\t**/`,
            `\t${useESModule ? "" : "export"} interface $${className} {`,
            `\t\t${cSData.join("\n\t\t")}`,
            `\t\t${genManualAreaCode(`$cdata`, cdict, `\t\t`)}`,
            `\t}`,
        )
    }
    if (!useESModule) {
        outlines.push(
            `}`,
            `${genManualAreaCode("$area4", cdict)}`
        )
    }
    return {
        code: outlines.join("\n"),
        path: _outFilePath,
        packagePath: cfilePackage,
        className,
        ext: getExt(),
        lang: "typescript",
        isClass: isCls,
        hasCfgClass
    }
}

/**
 * 检查手写代码区中的内容是否必须按 class 生成
 */
function hasClassCode(area2: string) {
    // 过滤掉注释的内容
    var tokenizer = /"|(\/\*)|(\*\/)|(\/\/)|\n|\r/g,
        in_string = false,
        in_multiline_comment = false,
        in_singleline_comment = false,
        tmp, tmp2, new_str = [], ns = 0, from = 0, lc: string, rc: string;

    tokenizer.lastIndex = 0;

    while (tmp = tokenizer.exec(area2)) {
        lc = RegExp["$`"];
        rc = RegExp["$'"];
        if (!in_multiline_comment && !in_singleline_comment) {
            tmp2 = lc.substring(from);
            if (!in_string) {
                tmp2 = tmp2.replace(/(\n|\r|\s)*/g, "");
            }
            if (tmp2) {
                new_str[ns++] = tmp2;
            }
        }
        from = tokenizer.lastIndex;

        if (tmp[0] == "\"" && !in_multiline_comment && !in_singleline_comment) {
            tmp2 = lc.match(/(\\)*$/);
            if (!in_string || !tmp2 || (tmp2[0].length % 2) == 0) {	// start of string with ", or unescaped " character found to end string
                in_string = !in_string;
            }
            from--; // include " character in next catch
            rc = area2.substring(from);
        }
        else if (tmp[0] == "/*" && !in_string && !in_multiline_comment && !in_singleline_comment) {
            in_multiline_comment = true;
        }
        else if (tmp[0] == "*/" && !in_string && in_multiline_comment && !in_singleline_comment) {
            in_multiline_comment = false;
        }
        else if (tmp[0] == "//" && !in_string && !in_multiline_comment && !in_singleline_comment) {
            in_singleline_comment = true;
        }
        else if ((tmp[0] == "\n" || tmp[0] == "\r") && !in_string && !in_multiline_comment && in_singleline_comment) {
            in_singleline_comment = false;
        }
        else if (!in_multiline_comment && !in_singleline_comment && !(/\n|\r|\s/.test(tmp[0]))) {
            new_str[ns++] = tmp[0];
        }
    }
    new_str[ns++] = rc;
    area2 = new_str.join("");

    //检查area2中是否有 `=`
    //有 = 必然有赋值 
    //有 /\)\s*?\{/ 必有方法实体，唯一例外的情况是 ") {" 作为key出现在字符串中，如 m:{") {":string}，但实际项目中还没有出现过这种情况
    area2 = area2.replace(/"[^"].*?"|'[^'].*?'/g, `""`);
    return /=|\)\s*?\{/mg.test(area2);
}

function init(fcfg: FileConfig, cfg: GlobalCfg) {
    _fcfg = fcfg;
    _cfg = cfg;
    cfilePackage = fcfg.cfilePackage || "";
    cSuper = fcfg.cSuper;
    cInterfaces = fcfg.cInterfaces || [];
    clientMainKey = fcfg.clientMainKey;
    cMainKeyType = undefined;
    useESModule = !!fcfg.useESModule;
    className = `${fcfg.name}${Suffix.Client}`;
    _outFilePath = path.join(fcfg.cPath, cfilePackage, className);
    cdict = getManualCodeInfo([_outFilePath + Ext.ClientCode, _outFilePath + Ext.ClientDefine]);
    cPros.length = 0;
    cLocal.length = 0;
    cSData.length = 0;
    isClass = false;
}

function getExt() {
    return isClass ? Ext.ClientCode : Ext.ClientDefine;
}

window.codeMakers = window.codeMakers || [];
window.codeMakers.push({
    name: "Client_H5_Typescript",
    side: CodeMakerSide.Client,
    init,
    addProperty,
    flash,
    getExt
})
