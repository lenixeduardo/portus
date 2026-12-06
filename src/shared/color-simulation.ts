import type {ColorMonitorStatus} from "./color-monitor-ipc";
export type SimulationInput={scenario:"normal"|"late"|"pending"|"invalid";weight:number;wavelengthNm:number;samples:Array<{minute:number;absorbance:number}>};
export type SimulationResult={synthetic:true;scenario:SimulationInput["scenario"];clock:string;steps:Array<{minute:number;absorbance:number|null;status:string;indicators:ColorMonitorStatus["indicators"]}>;issues:Array<{readingId:string;code:string}>;report:ColorMonitorStatus};
export type ColorDiagnostic={approvedProfiles:number;lastSnapshot:string|null;sourceRows:number;simulationRuns:number};
