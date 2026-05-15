use std::collections::VecDeque;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum GateType {
    And,
    Or,
    Xor,
    Not,
    Switch,
    Bulb,
    Tunnel,
    Clock,
    HexInput,
    HexDisplay,
}

#[derive(Clone, Debug)]
struct Target {
    node_id: usize,
    input_index: usize,
}

#[derive(Clone, Debug)]
struct Node {
    kind: GateType,
    inputs: Vec<u32>,
    outputs: Vec<u32>,
    targets: Vec<Vec<Target>>,
    in_queue: bool,
}

#[wasm_bindgen]
pub struct Simulator {
    nodes: Vec<Option<Node>>,
    update_queue: VecDeque<usize>,
}

#[wasm_bindgen]
impl Simulator {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Simulator {
        Simulator {
            nodes: Vec::new(),
            update_queue: VecDeque::new(),
        }
    }

    pub fn clear(&mut self) {
        self.nodes.clear();
        self.update_queue.clear();
    }

    pub fn add_node(&mut self, kind: GateType) -> usize {
        let (in_count, out_count) = match kind {
            GateType::And | GateType::Or | GateType::Xor => (2, 1),
            GateType::Not | GateType::Switch | GateType::Clock | GateType::HexInput => (1, 1),
            GateType::Tunnel => (1, 1),
            GateType::Bulb | GateType::HexDisplay => (1, 0),
        };

        let node = Node {
            kind,
            inputs: vec![0; in_count],
            outputs: vec![0; out_count],
            targets: vec![Vec::new(); out_count],
            in_queue: false,
        };
        let id = self.nodes.len();
        self.nodes.push(Some(node));
        id
    }

    pub fn remove_node(&mut self, node_id: usize) {
        if node_id < self.nodes.len() {
            self.nodes[node_id] = None;
        }
    }

    pub fn add_connection(
        &mut self,
        from_node: usize,
        from_out: usize,
        to_node: usize,
        to_in: usize,
    ) {
        if let Some(node) = &mut self.nodes[from_node] {
            node.targets[from_out].push(Target {
                node_id: to_node,
                input_index: to_in,
            });
            let current_val = node.outputs[from_out];
            if let Some(target_node) = &mut self.nodes[to_node] {
                target_node.inputs[to_in] = current_val;
            }
        }
        self.queue_node(to_node);
    }

    pub fn remove_connection(
        &mut self,
        from_node: usize,
        from_out: usize,
        to_node: usize,
        to_in: usize,
    ) {
        if let Some(node) = &mut self.nodes[from_node] {
            node.targets[from_out].retain(|t| !(t.node_id == to_node && t.input_index == to_in));
        }
        if let Some(target_node) = &mut self.nodes[to_node] {
            target_node.inputs[to_in] = 0;
        }
        self.queue_node(to_node);
    }

    pub fn set_node_value(&mut self, node_id: usize, val: u32) {
        if let Some(node) = &mut self.nodes[node_id] {
            node.inputs[0] = val;
        }
        self.queue_node(node_id);
    }

    pub fn tick_clocks(&mut self) {
        for i in 0..self.nodes.len() {
            if let Some(node) = &mut self.nodes[i] {
                if node.kind == GateType::Clock {
                    node.inputs[0] = if node.inputs[0] == 0 { 1 } else { 0 };
                    self.queue_node(i);
                }
            }
        }
    }

    pub fn get_node_output(&self, node_id: usize, out_index: usize) -> u32 {
        self.nodes[node_id]
            .as_ref()
            .map(|n| n.outputs[out_index])
            .unwrap_or(0)
    }

    pub fn get_node_input(&self, node_id: usize, in_index: usize) -> u32 {
        self.nodes[node_id]
            .as_ref()
            .map(|n| n.inputs[in_index])
            .unwrap_or(0)
    }

    pub fn update_until_stable(&mut self) {
        let mut steps = 0;
        let max_steps = 10000;
        while let Some(node_id) = self.update_queue.pop_front() {
            let node = match &mut self.nodes[node_id] {
                Some(n) => n,
                None => continue,
            };
            node.in_queue = false;

            let new_outputs = match node.kind {
                GateType::And => {
                    if node.inputs.is_empty() {
                        vec![0]
                    } else {
                        vec![node.inputs.iter().fold(!0u32, |acc, &x| acc & x)]
                    }
                }
                GateType::Or => {
                    if node.inputs.is_empty() {
                        vec![0]
                    } else {
                        vec![node.inputs.iter().fold(0u32, |acc, &x| acc | x)]
                    }
                }
                GateType::Xor => {
                    if node.inputs.is_empty() {
                        vec![0]
                    } else {
                        vec![node.inputs.iter().fold(0u32, |acc, &x| acc ^ x)]
                    }
                }
                GateType::Not => vec![if node.inputs.is_empty() {
                    0
                } else if node.inputs[0] == 0 {
                    1
                } else if node.inputs[0] == 1 {
                    0
                } else {
                    !node.inputs[0]
                }],
                GateType::Switch | GateType::Tunnel | GateType::Clock | GateType::HexInput => {
                    vec![if node.inputs.is_empty() {
                        0
                    } else {
                        node.inputs[0]
                    }]
                }
                GateType::Bulb | GateType::HexDisplay => vec![],
            };

            let mut targets_to_update = Vec::new();
            for (out_idx, &new_val) in new_outputs.iter().enumerate() {
                if new_val != node.outputs[out_idx] {
                    node.outputs[out_idx] = new_val;
                    for target in node.targets[out_idx].clone() {
                        targets_to_update.push((target.node_id, target.input_index, new_val));
                    }
                }
            }

            for (t_id, t_in_idx, val) in targets_to_update {
                if let Some(t_node) = &mut self.nodes[t_id] {
                    t_node.inputs[t_in_idx] = val;
                }
                self.queue_node(t_id);
            }
            steps += 1;
            if steps > max_steps {
                break;
            }
        }
    }

    fn queue_node(&mut self, node_id: usize) {
        if let Some(node) = &mut self.nodes[node_id] {
            if !node.in_queue {
                node.in_queue = true;
                self.update_queue.push_back(node_id);
            }
        }
    }

    pub fn resize_node_inputs(&mut self, node_id: usize, new_count: usize) {
        if let Some(node) = &mut self.nodes[node_id] {
            match node.kind {
                GateType::And | GateType::Or | GateType::Xor => {
                    node.inputs.resize(new_count, 0);
                }
                _ => return,
            }
        }

        self.queue_node(node_id);
    }
}
