import {describe,it,expect} from "vitest";
import {passwordAllowed} from "../../shared/operational-password";
describe("operational credentials",()=>{
 it("accepts exactly four alphanumeric characters for operators",()=>{expect(passwordAllowed("A123","operator","PRODUCTION")).toBe(true);expect(passwordAllowed("1234","laboratory","LABORATORY")).toBe(true);expect(passwordAllowed("A!23","operator")).toBe(false);expect(passwordAllowed("abcde","operator")).toBe(false)});
 it("does not weaken privileged credentials",()=>{for(const role of ["master","admin","supervisor"])expect(passwordAllowed("A123",role)).toBe(false)});
 it("preserves existing password policy",()=>expect(passwordAllowed("existing-password","operator")).toBe(true));
});
