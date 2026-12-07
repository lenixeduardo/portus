export interface ColorForecast { status:string; model:string; nextAnalysisAt?:string; alarmAt?:string; }
export interface ColorBatch { batchId:string; batchCode:string; status?:string; readings?:Array<{readingId:string;absorbance:number;wavelengthNm:number|null;capturedAt:string;operatorId:string|null}>; pairs?:Array<{absorbance:number;weightOperatorId?:string|null;colorOperatorId?:string|null}>; issues?:unknown[]; forecast?:ColorForecast }
export interface ColorAlarm { id:string; batch_id:string; scheduled_at:string; issued_at:string; captured_at:string|null; delay_seconds:string|null; late:boolean|null }
export interface ColorHistory { batch_id:string; revision:number; payload:ColorForecast }
export interface ColorMonitorStatus { snapshot:{observed_at:string;payload:{batches:ColorBatch[]}}|null; alarms:ColorAlarm[]; history:ColorHistory[]; indicators:{issued:number;attended:number;pending:number;overdue:number;late:number;meanDelaySeconds:number|null}; stale:boolean }
