import { Sidebar } from "@/components/sidebar";
import { EmployeeMaster } from "@/components/employee-master";

export default function EmployeesPage() {
  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName="Akses umum" userRole="HRM Workspace" authenticated={false}/>
      <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
        <div className="mx-auto max-w-[1500px]">
          <EmployeeMaster/>
        </div>
      </main>
    </div>
  );
}
