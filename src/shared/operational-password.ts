export function isOperationalRole(role?:string,sector?:string):boolean {
 return (role===undefined||role==="operator"||role==="laboratory")&&(sector===undefined||sector==="PRODUCTION"||sector==="LABORATORY");
}
export function isOperationalPin(value:string):boolean{return /^[A-Za-z0-9]{4}$/.test(value)}
export function passwordAllowed(value:string,role?:string,sector?:string):boolean{
 return (value.length>=8&&value.length<=100)||(isOperationalRole(role,sector)&&isOperationalPin(value));
}
export function passwordError(value:string,role?:string,sector?:string):string|null{
 return passwordAllowed(value,role,sector)?null:isOperationalRole(role,sector)?"Use 4 caracteres alfanuméricos ou uma senha de 8 a 100 caracteres.":"Use uma senha de 8 a 100 caracteres.";
}
