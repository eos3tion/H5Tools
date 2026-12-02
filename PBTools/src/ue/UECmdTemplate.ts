const fs: typeof import("fs") = nodeRequire("fs");


const ident = `\t`;


/** 既有文件里的整数指令号常量；不限制前缀与行尾，\r\n 与 \n 都能读 */
const regIntValue = /\bNetCMD\s+([A-Z][A-Za-z0-9_$]*)\s*=\s*(\d+)\s*;/g;

/** 按文件路径累积的指令数据：多页面生成时不再依赖第二次从磁盘读回 */
const cacheByFile: { [file: string]: { dict: { [name: string]: number }; eol: string } } = {};

/**
 * 用于创建指令号常量文件
 *
 * 消息名到指令号只来自 (icmd) 选项，旧的 (cmd) 字符串已经废弃，这里不再参与任何逻辑
 *
 * 协议数据按 wiki 页面分多次传进来：第一次调用读既有文件作为基线，
 * 之后同一文件的调用继续在基线上合并，最后写回；
 * 协议里改了编号时以新编号覆盖并提示
 *
 * @export
 * @class CmdTemplate
 */

export function addCmds(file: string, names: string[], c2stype: string, error: Function, ModuleAPIName: string, icmds: { [name: string]: number }) {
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
                error(`没有从 ${file} 读到任何已有指令，本次只写入本页数据`);
            }
        }

        cache = { dict: dict, eol: eol };
        cacheByFile[file] = cache;
    }

    const intDict = cache.dict;
    const baseCount = Object.keys(intDict).length;

    // 合并本页数据：基线里已有但本页没出现的常量原样保留
    let added = 0;
    let changed = 0;
    for (const name of names) {
        const icmd = icmds[name];
        const old = intDict[name];
        if (icmd === undefined) {
            // 这一页没写 (icmd)：基线里已下发的编号继续沿用，不能因为某页漏写就把常量清掉
            if (old !== undefined) {
                continue;
            }
            error(`${name} 缺少整数指令号（(icmd)）`);
            continue;
        }
        if (old === undefined) {
            added++;
        } else if (old != icmd) {
            // 协议改了编号：直接覆盖，只提示一条
            error(`${name} 的指令号由 ${old} 改为 ${icmd}（已覆盖）`);
            changed++;
        }
        intDict[name] = icmd;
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
 * 本次生成：既有 ${baseCount} 条，新增 ${added} 条，变更 ${changed} 条，共 ${arr.length} 条。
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
