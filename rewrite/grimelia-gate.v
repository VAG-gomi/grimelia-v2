module grimelia_gate(input wire judge_a,input wire judge_b,input wire judge_c,input wire forbidden,output wire decide,output wire hold);
  wire majority = (judge_a & judge_b) | (judge_a & judge_c) | (judge_b & judge_c);
  assign decide = majority & ~forbidden;
  assign hold = ~decide;
endmodule
