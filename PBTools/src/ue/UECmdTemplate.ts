const fs: typeof import("fs") = nodeRequire("fs");


const ident = `\t`;


/** 既有文件里的整数指令号常量 */
const regIntValue = /\s*inline static constexpr NetCMD ([A-Z][a-zA-Z_$0-9]+) = (\d+);\n/g;

/**
 * 用于创建指令号常量文件
 * 
 * 指令在协议里就是一个 uint32，生成物只有常量，不再输出名称映射表
 * 
 * @export
 * @class CmdTemplate
 */

export function addCmds(file: string, cmds: UECmdDict, c2stype: string, error: Function, ModuleAPIName: string, icmds_c: { [cmd: string]: number }, icmds_s: { [icmd: number]: string }) {
    // 常量名 -> 整数指令号
    const intDict: { [name: string]: number } = {};

    // 先读既有文件：同一指令的编号一旦下发就不能再变，这里用旧值做一致性校验，
    // 同时保留协议里已删除的旧常量，避免服务端仍在使用时客户端把编号弄丢
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const content = fs.readFileSync(file, "utf8");
        regIntValue.lastIndex = 0;
        while (true) {
            const res = regIntValue.exec(content);
            if (!res) {
                break;
            }
            intDict[res[1]] = parseInt(res[2], 10);
        }
    }

    // icmds_s 是“指令号 -> 指令值”，反查成“指令值 -> 指令号”供服务端消息使用
    const sCmdToInt: { [cmd: string]: number } = {};
    for (const icmd in icmds_s) {
        sCmdToInt[icmds_s[icmd]] = parseInt(icmd, 10);
    }

    for (const name in cmds) {
        const cmd = cmds[name];
        // 客户端指令走 C 表，其余按服务端消息处理
        const icmd = name.endsWith(c2stype) ? icmds_c[cmd] : sCmdToInt[cmd];
        if (icmd === undefined) {
            error(`${name} 缺少整数指令号（cmd: ${cmd}）`);
            continue;
        }
        const old = intDict[name];
        if (old !== undefined && old != icmd) {
            error(`${name} 的整数指令号与已存在的值不一致：${old} != ${icmd}`);
        } else {
            intDict[name] = icmd;
        }
    }

    // 按常量名排序，保证生成结果稳定
    let arr = Object.keys(intDict);
    arr.sort();

    let c = `#pragma once
#include "NetCore.h"

/**
 * 网络指令号表：指令在协议里就是一个 uint32，没有名称形态。
 * 客户端发往服务端的指令以 ${c2stype} 结尾，服务端下发的消息以 _S 结尾。
 * 本文件由 PBTools 生成，请勿手工修改。
 */
class ${ModuleAPIName}NetCMDs
{
public:
`;
    for (let i = 0; i < arr.length; i++) {
        let name = arr[i];
        c += `${ident}inline static constexpr NetCMD ${name} = ${intDict[name]};\n`;
    }
    c += `};\n`;
    fs.writeFileSync(file, c);
    return c;
}