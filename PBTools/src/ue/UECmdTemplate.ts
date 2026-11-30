const fs: typeof import("fs") = nodeRequire("fs");


const ident = `\t`;


/** 既有文件里的整数指令号常量；不限制前缀与行尾，\r\n 与 \n 都能读 */
const regIntValue = /\bNetCMD\s+([A-Z][A-Za-z0-9_$]*)\s*=\s*(\d+)\s*;/g;

/** 按文件路径累积的指令数据：多页面生成时不再依赖第二次从磁盘读回 */
const cacheByFile: { [file: string]: { dict: { [name: string]: number }; eol: string } } = {};

/**
 * 用于创建指令号常量文件
 *
 * 指令在协议里就是一个 4 字节整型，生成物只有常量，不再输出名称映射表
 *
 * 协议数据是按 wiki 页面分多次传进来的：第一次调用读既有文件作为基线，
 * 之后同一文件的调用直接在这个基线上继续合并，最后写回，
 * 多页面因此逐页累积，已下发过的编号不会因为后来的页面没再出现而丢失
 *
 * @export
 * @class CmdTemplate
 */

export function addCmds(file: string, cmds: UECmdDict, c2stype: string, error: Function, ModuleAPIName: string, icmds_c: { [cmd: string]: number }, icmds_s: { [icmd: number]: string }) {
    let cache = cacheByFile[file];

    if (!cache) {
        // 常量名 -> 整数指令号：以既有文件为基线
        const dict: { [name: string]: number } = {};
        // 写回时沿用既有文件的换行风格，避免一次生成就把整个文件的行尾改掉
        let eol = "\n";

        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
            const content = fs.readFileSync(file, "utf8");
            if (content.indexOf("\r\n") >= 0) {
                eol = "\r\n";
            }
            regIntValue.lastIndex = 0;
            while (true) {
                const res = regIntValue.exec(content);
                if (!res) {
                    break;
                }
                dict[res[1]] = parseInt(res[2], 10);
            }
            if (Object.keys(dict).length === 0) {
                error(`没有从 ${file} 读到任何已有指令，本次只会写入本页数据`);
            }
        }

        cache = { dict: dict, eol: eol };
        cacheByFile[file] = cache;
    }

    const intDict = cache.dict;
    const baseCount = Object.keys(intDict).length;

    // 本页新数据：icmds_s 是"指令号 -> 指令名"，反查成"指令名 -> 指令号"
    const sCmdToInt: { [cmd: string]: number } = {};
    for (const icmd in icmds_s) {
        sCmdToInt[icmds_s[icmd]] = parseInt(icmd, 10);
    }

    // 合并：本页数据并入基线。同一指令的编号一旦下发就不能再变，
    // 基线里已有但本页没出现的常量原样保留
    let added = 0;
    for (const name in cmds) {
        const cmd = cmds[name];
        // 客户端指令走 C 表，其余按服务端消息处理
        const icmd = name.endsWith(c2stype) ? icmds_c[cmd] : sCmdToInt[cmd];
        const old = intDict[name];
        if (icmd === undefined) {
            // 这一页没写 (icmd) 时，沿用基线里已下发的编号，不能因为某页漏写就把常量清掉
            if (old !== undefined) {
                continue;
            }
            error(`${name} 缺少整数指令号（cmd: ${cmd}）`);
            continue;
        }
        if (old !== undefined && old != icmd) {
            error(`${name} 的整数指令号与已存在的值不一致：${old} != ${icmd}`);
        } else {
            if (old === undefined) {
                added++;
            }
            intDict[name] = icmd;
        }
    }

    // 按常量名排序，保证生成结果稳定
    const arr = Object.keys(intDict);
    arr.sort();

    let c = `#pragma once
#include "NetCore.h"

/**
 * 网络指令号表：指令在协议里就是一个 4 字节整型，没有名称形态。
 * 客户端发往服务端的指令以 ${c2stype} 结尾，服务端下发的消息以 _S 结尾。
 * 本文件由 PBTools 生成，请勿手工修改。
 * 本次生成：既有 ${baseCount} 条，本页新增 ${added} 条，共 ${arr.length} 条。
 */
class ${ModuleAPIName}NetCMDs
{
public:
`;
    for (let i = 0; i < arr.length; i++) {
        const name = arr[i];
        c += `${ident}inline static constexpr NetCMD ${name} = ${intDict[name]};\n`;
    }
    c += `};\n`;
    if (cache.eol !== "\n") {
        c = c.replace(/\n/g, cache.eol);
    }
    fs.writeFileSync(file, c);
    return c;
}
